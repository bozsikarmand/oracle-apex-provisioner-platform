import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface TerraformConfig {
  repoPath: string;
  workDir: string;
  env: Record<string, string>;
}

export interface TerraformResult {
  success: boolean;
  exitCode: number;
  output: string;
  error?: string;
}

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export interface LogEntry {
  timestamp: Date;
  level: LogLevel;
  message: string;
}

/**
 * Terraform/OpenTofu runner with streaming output
 */
export class TerraformRunner extends EventEmitter {
  private process: ChildProcess | null = null;
  private output: string[] = [];
  private isRunning = false;

  constructor(private config: TerraformConfig) {
    super();
  }

  /**
   * Check if tofu or terraform is available
   */
  static async getExecutable(): Promise<string> {
    // Prefer OpenTofu
    try {
      const { exec } = await import('child_process');
      const { promisify } = await import('util');
      const execAsync = promisify(exec);

      await execAsync('tofu --version');
      return 'tofu';
    } catch {
      try {
        const { exec } = await import('child_process');
        const { promisify } = await import('util');
        const execAsync = promisify(exec);

        await execAsync('terraform --version');
        return 'terraform';
      } catch {
        throw new Error('Neither tofu nor terraform found in PATH');
      }
    }
  }

  /**
   * Prepare workspace for tenant
   */
  async prepareWorkspace(tenantId: string): Promise<string> {
    const workspacePath = path.join(this.config.workDir, `tenant-${tenantId}`);

    // Create workspace directory
    await fs.mkdir(workspacePath, { recursive: true });

    // Copy terraform files from repo
    const srcPath = path.join(this.config.repoPath, 'infrastructure', 'terraform', 'environments', 'prod');

    // Copy main files
    const files = await fs.readdir(srcPath);
    for (const file of files) {
      if (file.endsWith('.tf') || file.endsWith('.tf.json')) {
        const src = path.join(srcPath, file);
        const dest = path.join(workspacePath, file);
        await fs.copyFile(src, dest);
      }
    }

    return workspacePath;
  }

  /**
   * Write terraform.tfvars for tenant
   */
  async writeTfvars(workspacePath: string, vars: Record<string, any>): Promise<void> {
    const lines: string[] = [];

    for (const [key, value] of Object.entries(vars)) {
      if (typeof value === 'string') {
        lines.push(`${key} = "${value}"`);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        lines.push(`${key} = ${value}`);
      } else if (Array.isArray(value)) {
        lines.push(`${key} = ${JSON.stringify(value)}`);
      } else if (typeof value === 'object') {
        lines.push(`${key} = ${JSON.stringify(value)}`);
      }
    }

    await fs.writeFile(path.join(workspacePath, 'terraform.tfvars'), lines.join('\n'));
  }

  /**
   * Run terraform init
   */
  async init(workspacePath: string): Promise<TerraformResult> {
    return this.run(['init', '-no-color'], workspacePath);
  }

  /**
   * Run terraform plan
   */
  async plan(workspacePath: string): Promise<TerraformResult> {
    return this.run(['plan', '-no-color', '-input=false'], workspacePath);
  }

  /**
   * Run terraform apply
   */
  async apply(workspacePath: string): Promise<TerraformResult> {
    return this.run(['apply', '-no-color', '-input=false', '-auto-approve'], workspacePath);
  }

  /**
   * Run terraform destroy
   */
  async destroy(workspacePath: string): Promise<TerraformResult> {
    return this.run(['destroy', '-no-color', '-input=false', '-auto-approve'], workspacePath);
  }

  /**
   * Run terraform output
   */
  async getOutput(workspacePath: string): Promise<Record<string, any>> {
    const result = await this.run(['output', '-json'], workspacePath);
    if (result.success) {
      try {
        return JSON.parse(result.output);
      } catch {
        return {};
      }
    }
    return {};
  }

  /**
   * Cancel running operation
   */
  cancel(): void {
    if (this.process) {
      this.process.kill('SIGTERM');
      this.emit('log', { timestamp: new Date(), level: 'WARN', message: 'Operation cancelled' });
    }
  }

  /**
   * Get current running status
   */
  get running(): boolean {
    return this.isRunning;
  }

  /**
   * Run terraform command with streaming output
   */
  private async run(args: string[], workspacePath: string): Promise<TerraformResult> {
    if (this.isRunning) {
      throw new Error('Another terraform operation is already running');
    }

    const executable = await TerraformRunner.getExecutable();
    this.isRunning = true;
    this.output = [];

    return new Promise((resolve) => {
      this.emit('log', {
        timestamp: new Date(),
        level: 'INFO',
        message: `Running: ${executable} ${args.join(' ')}`,
      });

      this.process = spawn(executable, args, {
        cwd: workspacePath,
        env: { ...process.env, ...this.config.env },
      });

      this.process.stdout?.on('data', (data: Buffer) => {
        const text = data.toString();
        this.output.push(text);
        this.parseAndEmitLogs(text);
      });

      this.process.stderr?.on('data', (data: Buffer) => {
        const text = data.toString();
        this.output.push(text);
        this.emit('log', { timestamp: new Date(), level: 'ERROR', message: text });
      });

      this.process.on('close', (code) => {
        this.isRunning = false;
        this.process = null;

        const result: TerraformResult = {
          success: code === 0,
          exitCode: code ?? 1,
          output: this.output.join(''),
        };

        if (code !== 0) {
          result.error = `Process exited with code ${code}`;
        }

        this.emit('complete', result);
        resolve(result);
      });

      this.process.on('error', (err) => {
        this.isRunning = false;
        this.process = null;

        const result: TerraformResult = {
          success: false,
          exitCode: 1,
          output: this.output.join(''),
          error: err.message,
        };

        this.emit('error', err);
        this.emit('complete', result);
        resolve(result);
      });
    });
  }

  /**
   * Parse terraform output and emit appropriate log levels
   */
  private parseAndEmitLogs(text: string): void {
    const lines = text.split('\n').filter((l) => l.trim());

    for (const line of lines) {
      let level: LogLevel = 'INFO';

      if (line.includes('Error:') || line.includes('error:')) {
        level = 'ERROR';
      } else if (line.includes('Warning:') || line.includes('warning:')) {
        level = 'WARN';
      } else if (line.includes('Plan:') || line.includes('Apply complete')) {
        level = 'INFO';
      } else if (line.startsWith('  ') || line.includes('->')) {
        level = 'DEBUG';
      }

      this.emit('log', { timestamp: new Date(), level, message: line });
    }
  }
}
