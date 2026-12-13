/**
 * Danphe-Web public types.
 * The framework runtime is plain JavaScript; these declarations cover the
 * documented public surface (TitanDB, external DB adapters, icon buckets).
 * Everything else is intentionally typed loosely (index signature) to avoid
 * over-promising APIs that evolve with the register engine.
 */

export interface ExternalDBConfig {
  type?: 'titan' | 'sqlite' | 'mongodb' | 'mongo' | 'postgres' | 'postgresql' | 'pg' | 'mysql';
  url?: string;
  connectionString?: string;
  filePath?: string;
  dbName?: string;
  database?: string;
  seed?: number;
  syncWal?: boolean;
  compactThreshold?: number;
}

export interface ExternalStore {
  put(collection: string, doc: Record<string, any>): Promise<any>;
  get(collection: string, id: string | number): Promise<any | null>;
  find(collection: string): Promise<any[]>;
  query(collection: string, filter?: Record<string, any> | ((doc: any) => boolean)): Promise<any[]>;
  update(collection: string, id: string | number, patch: Record<string, any>): Promise<any | null>;
  remove(collection: string, id: string | number): Promise<boolean>;
  close(): Promise<void>;
}

export interface AppContext {
  /** Read current server state value by key. */
  rx: (key: string) => any;
  /** Write state value; broadcasts an SSE patch so browsers update live. */
  tx: (key: string, value: any) => void;
  store: any;
  /** Raw action value sent by the client. */
  value: string;
  /** Alias of value (demo handlers use either name). */
  data: string;
  /** Form values payload from flip-card save / target actions (slot_* keys). */
  values: Record<string, any>;
}

/** app.logic.js module shape: action-name -> handler. Return true = handled. */
export type AppLogic = Record<string, (ctx: AppContext) => void | Promise<void>>;

export declare function createExternalDB(config?: ExternalDBConfig): Promise<ExternalStore>;

export interface ModbusRegisterMap {
  reg: number;
  slaveId?: number;
  unitId?: number;
  kind?: 'register' | 'coil' | 'discrete';
  fc?: number;
  address?: number;
  type?: 'uint16' | 'int16' | 'uint32' | 'int32' | 'float32';
  scale?: number;
  offset?: number;
  wordOrder?: 'ABCD' | 'CDAB' | 'BADC' | 'DCBA';
  byteOrder?: string;
  writeFc?: number;
  quantity?: number;
  qty?: number;
  name?: string;
}

export type ModbusTransport =
  | { type: 'tcp'; host: string; port: number }
  | { type: 'rtu'; portPath: string; baudRate: number; dataBits?: number; stopBits?: number; parity?: string; rtscts?: boolean; xon?: boolean; xoff?: boolean }
  | { type: 'rtu' | 'serial' | 'stream'; stream?: any; port?: any; portPath?: string; baudRate?: number };

export interface ModbusConfig {
  transport: ModbusTransport;
  slaveId?: number;
  registers: ModbusRegisterMap[];
  pollMs?: number;
  timeoutMs?: number;
  onRegister?: (reg: number, val: number, entry: ModbusRegisterMap) => void;
  onError?: (err: Error) => void;
}

export declare class ModbusBridge {
  constructor(config: ModbusConfig);
  connect(): Promise<this>;
  start(): this;
  stop(): void;
  pollOnce(): Promise<void>;
  writeRegister(reg: number, value: number): Promise<any>;
  static crc16(buf: Buffer): number;
}

export interface TitanDBOptions {
  filePath?: string;
  seed?: number;
  syncWal?: boolean;
  compactThreshold?: number;
}

export interface CompactResult {
  beforeBytes: number;
  afterBytes: number;
  liveRecords: number;
}

export declare class TitanDB {
  constructor(options?: TitanDBOptions);
  put(collection: string, doc: Record<string, any>): any;
  get(id: string | number): any | null;
  find(collection?: string): any[];
  query(collection: string, filter?: Record<string, any> | ((doc: any) => boolean)): any[];
  update(id: string | number, patch: Record<string, any>): any | null;
  remove(id: string | number): boolean;
  findRelated(collection: string, foreignKeyField: string, foreignKeyValue: any): any[];
  join(parentCol: string, childCol: string, joinKey: string, asField?: string): any[];
  executeTarget(directive: string, collection: string, payload?: Record<string, any>): any;
  compact(): CompactResult;
  ingestSerialBytes(buf: Buffer): any;
  generateRollingToken(epochSec?: number): number;
  verifyRollingToken(token: number, epochSec?: number): boolean;
  close(): void;
}

declare const DanpheWeb: {
  [key: string]: any;
  TitanDB: typeof TitanDB;
  createExternalDB: typeof createExternalDB;
  ExternalDB: {
    createDatabase: typeof createExternalDB;
    TitanStore: any;
    SqliteStore: any;
    MongoStore: any;
    SqlStore: any;
  };
  ModbusBridge: typeof ModbusBridge;
  h: (tag: string, props?: any, ...children: any[]) => any;
  html: (...args: any[]) => any;
  render: (vnode: any, target?: any) => any;
  reg: (decl: string) => any;
  store: any;
  DanpheStore: any;
  router: any;
  generateCoreCSS: () => string;
  TitanJSX: any;
  TitanWidgets: any;
  TitanRegisters: any;
  defineRegisters: (decl: string) => any;
};

export default DanpheWeb;

// JSX intrinsic support: Danphe <icon> (name string | int id, value buckets, rx binding)
// plus common HTML elements with Danphe props (tx/rx/slot/target/page/state).
declare global {
  namespace JSX {
    interface DanpheProps {
      tx?: string;
      rx?: string;
      slot?: string | number;
      target?: string;
      page?: string | number;
      state?: string;
      className?: string;
      style?: any;
      children?: any;
      [key: string]: any;
    }
    interface IconProps extends DanpheProps {
      name?: string | number;
      value?: string | number;
      size?: number | string;
    }
    interface Element {}
    interface IntrinsicElements {
      icon: IconProps;
      'flip-card': DanpheProps;
      card: DanpheProps;
      div: DanpheProps;
      span: DanpheProps;
      p: DanpheProps;
      h1: DanpheProps;
      h2: DanpheProps;
      h3: DanpheProps;
      h4: DanpheProps;
      h5: DanpheProps;
      h6: DanpheProps;
      button: DanpheProps;
      input: DanpheProps;
      img: DanpheProps;
      a: DanpheProps;
      header: DanpheProps;
      footer: DanpheProps;
      main: DanpheProps;
      section: DanpheProps;
      nav: DanpheProps;
      form: DanpheProps;
      label: DanpheProps;
      select: DanpheProps;
      textarea: DanpheProps;
      ul: DanpheProps;
      ol: DanpheProps;
      li: DanpheProps;
      table: DanpheProps;
      thead: DanpheProps;
      tbody: DanpheProps;
      tr: DanpheProps;
      td: DanpheProps;
      th: DanpheProps;
    }
  }
}
