import nodemailer from 'nodemailer';
import { prisma } from '../index.js';

interface EmailConfig {
  host: string;
  port: number;
  secure: boolean;
  auth?: {
    user: string;
    pass: string;
  };
  from: string;
}

let transporter: nodemailer.Transporter | null = null;
let emailConfig: EmailConfig | null = null;

/**
 * Initialize the email transporter
 */
export function initializeEmail(): void {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || 'APEX Provisioner <noreply@apex-provisioner.local>';

  if (!host) {
    console.log('Email notifications disabled: SMTP_HOST not configured');
    return;
  }

  emailConfig = {
    host,
    port,
    secure: port === 465,
    auth: user && pass ? { user, pass } : undefined,
    from,
  };

  transporter = nodemailer.createTransport({
    host: emailConfig.host,
    port: emailConfig.port,
    secure: emailConfig.secure,
    auth: emailConfig.auth,
  });

  console.log(`Email notifications enabled via ${host}:${port}`);
}

/**
 * Check if email is configured
 */
export function isEmailEnabled(): boolean {
  return transporter !== null;
}

/**
 * Send a job status notification email
 */
export async function sendJobStatusEmail(
  jobId: string,
  status: 'COMPLETED' | 'FAILED' | 'CANCELLED',
  error?: string
): Promise<void> {
  if (!transporter || !emailConfig) {
    return;
  }

  try {
    // Get job with tenant info
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      include: {
        tenant: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    if (!job || !job.tenant?.email) {
      return;
    }

    const statusEmoji = status === 'COMPLETED' ? '✅' : status === 'FAILED' ? '❌' : '⚪';
    const statusText = status === 'COMPLETED' ? 'completed successfully' : status === 'FAILED' ? 'failed' : 'was cancelled';

    const subject = `${statusEmoji} Job ${status}: ${job.type} for ${job.tenant.name}`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #1f2937; color: white; padding: 20px; border-radius: 8px 8px 0 0; }
    .content { background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px; }
    .status-badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 14px; font-weight: 500; }
    .status-completed { background: #d1fae5; color: #065f46; }
    .status-failed { background: #fee2e2; color: #991b1b; }
    .status-cancelled { background: #f3f4f6; color: #374151; }
    .detail { margin: 10px 0; }
    .label { color: #6b7280; font-size: 12px; text-transform: uppercase; }
    .value { font-weight: 500; }
    .error-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px; margin-top: 16px; }
    .error-title { color: #991b1b; font-weight: 600; margin-bottom: 4px; }
    .error-message { color: #b91c1c; font-family: monospace; font-size: 14px; }
    .footer { text-align: center; margin-top: 20px; color: #9ca3af; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 style="margin: 0; font-size: 18px;">APEX Provisioner</h1>
    </div>
    <div class="content">
      <p>Your provisioning job ${statusText}.</p>

      <div class="detail">
        <div class="label">Status</div>
        <div class="value">
          <span class="status-badge status-${status.toLowerCase()}">${status}</span>
        </div>
      </div>

      <div class="detail">
        <div class="label">Job Type</div>
        <div class="value">${job.type}</div>
      </div>

      <div class="detail">
        <div class="label">Tenant</div>
        <div class="value">${job.tenant.name}</div>
      </div>

      <div class="detail">
        <div class="label">Job ID</div>
        <div class="value" style="font-family: monospace; font-size: 12px;">${job.id}</div>
      </div>

      <div class="detail">
        <div class="label">Started</div>
        <div class="value">${job.startedAt ? new Date(job.startedAt).toLocaleString() : 'N/A'}</div>
      </div>

      <div class="detail">
        <div class="label">Completed</div>
        <div class="value">${job.completedAt ? new Date(job.completedAt).toLocaleString() : 'N/A'}</div>
      </div>

      ${error ? `
      <div class="error-box">
        <div class="error-title">Error Details</div>
        <div class="error-message">${escapeHtml(error)}</div>
      </div>
      ` : ''}
    </div>
    <div class="footer">
      <p>This is an automated message from APEX Provisioner.</p>
    </div>
  </div>
</body>
</html>
    `.trim();

    const text = `
APEX Provisioner - Job ${status}

Your provisioning job ${statusText}.

Status: ${status}
Job Type: ${job.type}
Tenant: ${job.tenant.name}
Job ID: ${job.id}
Started: ${job.startedAt ? new Date(job.startedAt).toLocaleString() : 'N/A'}
Completed: ${job.completedAt ? new Date(job.completedAt).toLocaleString() : 'N/A'}
${error ? `\nError: ${error}` : ''}

This is an automated message from APEX Provisioner.
    `.trim();

    await transporter.sendMail({
      from: emailConfig.from,
      to: job.tenant.email,
      subject,
      text,
      html,
    });

    console.log(`Email notification sent to ${job.tenant.email} for job ${jobId}`);
  } catch (err) {
    // Don't fail the job if email fails
    console.error('Failed to send email notification:', err);
  }
}

/**
 * Send workspace request status notification
 */
export async function sendWorkspaceRequestEmail(
  requestId: string,
  action: 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'FAILED',
  reviewNote?: string
): Promise<void> {
  if (!transporter || !emailConfig) return;

  try {
    const request = await prisma.workspaceRequest.findUnique({
      where: { id: requestId },
      include: {
        requester: { select: { email: true, name: true } },
        workspace: {
          select: {
            name: true,
            sharedDatabase: { select: { ordsBaseUrl: true } },
          },
        },
      },
    });

    if (!request?.requester?.email) return;

    const statusMessages: Record<string, { emoji: string; subject: string; body: string }> = {
      APPROVED: {
        emoji: '✅',
        subject: `Workspace "${request.workspaceName}" approved`,
        body: 'Your workspace request has been approved and is being provisioned. You will receive another email when it is ready.',
      },
      REJECTED: {
        emoji: '❌',
        subject: `Workspace "${request.workspaceName}" rejected`,
        body: `Your workspace request has been rejected.${reviewNote ? ` Reason: ${reviewNote}` : ''}`,
      },
      COMPLETED: {
        emoji: '🚀',
        subject: `Workspace "${request.workspaceName}" is ready`,
        body: `Your workspace has been provisioned and is ready to use.${
          request.workspace?.sharedDatabase?.ordsBaseUrl
            ? ` Access it at: ${request.workspace.sharedDatabase.ordsBaseUrl}/${request.workspaceName.toLowerCase()}`
            : ''
        }`,
      },
      FAILED: {
        emoji: '⚠️',
        subject: `Workspace "${request.workspaceName}" provisioning failed`,
        body: 'Your workspace provisioning has failed. An administrator has been notified and will investigate.',
      },
    };

    const msg = statusMessages[action];
    if (!msg) return;

    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8">
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
  .container { max-width: 600px; margin: 0 auto; padding: 20px; }
  .header { background: #1f2937; color: white; padding: 20px; border-radius: 8px 8px 0 0; }
  .content { background: #f9fafb; padding: 20px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px; }
  .detail { margin: 10px 0; }
  .label { color: #6b7280; font-size: 12px; text-transform: uppercase; }
  .value { font-weight: 500; }
  .footer { text-align: center; margin-top: 20px; color: #9ca3af; font-size: 12px; }
</style>
</head>
<body>
  <div class="container">
    <div class="header"><h1 style="margin: 0; font-size: 18px;">APEX Provisioner</h1></div>
    <div class="content">
      <p>Hi ${escapeHtml(request.requester.name)},</p>
      <p>${escapeHtml(msg.body)}</p>
      <div class="detail"><div class="label">Workspace</div><div class="value">${escapeHtml(request.workspaceName)}</div></div>
      <div class="detail"><div class="label">Plan</div><div class="value">${request.plan}</div></div>
      ${reviewNote ? `<div class="detail"><div class="label">Note</div><div class="value">${escapeHtml(reviewNote)}</div></div>` : ''}
    </div>
    <div class="footer"><p>This is an automated message from APEX Provisioner.</p></div>
  </div>
</body>
</html>`.trim();

    const text = `Hi ${request.requester.name},\n\n${msg.body}\n\nWorkspace: ${request.workspaceName}\nPlan: ${request.plan}\n${reviewNote ? `Note: ${reviewNote}\n` : ''}\nThis is an automated message from APEX Provisioner.`;

    await transporter.sendMail({
      from: emailConfig.from,
      to: request.requester.email,
      subject: `${msg.emoji} ${msg.subject}`,
      text,
      html,
    });

    console.log(`Workspace email sent to ${request.requester.email}: ${action}`);
  } catch (err) {
    console.error('Failed to send workspace email:', err);
  }
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text: string): string {
  const htmlEntities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return text.replace(/[&<>"']/g, (char) => htmlEntities[char]);
}
