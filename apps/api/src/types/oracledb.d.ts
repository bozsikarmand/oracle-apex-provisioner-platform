declare module 'oracledb' {
  export interface ConnectionAttributes {
    user?: string;
    password?: string;
    connectString?: string;
    privilege?: number;
  }

  export interface ExecuteResult<T = any> {
    rows?: T[];
    rowsAffected?: number;
    outBinds?: Record<string, any>;
  }

  export interface Connection {
    execute<T = any>(sql: string, binds?: any, options?: any): Promise<ExecuteResult<T>>;
    commit(): Promise<void>;
    close(): Promise<void>;
  }

  export const SYSDBA: number;
  export function getConnection(attrs: ConnectionAttributes): Promise<Connection>;
  export let initOracleClient: any;
}
