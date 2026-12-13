// Type-usage fixture: exercised by `npm run typecheck` (tsc --noEmit).
// Verifies the public .d.ts surface compiles: TitanDB, ExternalDB, AppLogic, JSX icon/flip-card.
import DanpheWeb, { createExternalDB, TitanDB, AppLogic, ExternalStore } from 'danphe-web';

const db = new TitanDB({ filePath: 'test.wal', compactThreshold: 1024 });
db.put('items', { id: 1, slot_1: 'Keyboard' });
const found = db.find('items');
const one = db.get(1);
const compacted = db.compact();
db.close();

async function demo(): Promise<void> {
  const store: ExternalStore = await createExternalDB({ type: 'sqlite', filePath: 'demo.sqlite' });
  await store.put('items', { id: 1, slot_1: 'Mouse' });
  const got = await store.get('items', 1);
  await store.update('items', 1, { slot_1: 'Mouse Pro' });
  await store.remove('items', 1);
  await store.close();
  void got;
}

const logic: AppLogic = {
  'token::next': async ({ rx, tx, values }) => {
    const next = (parseInt(rx('token::current'), 10) || 0) + 1;
    tx('token::current', next);
    void values;
  },
};

const el = (
  <div collection="items">
    <flip-card data-col="items" data-id="1">
      <div target="mirror">
        <span slot="1">Item</span>
        <icon name="home" size={16} />
        <icon name={5} size={20} />
        <icon value={87} size={20} />
        <icon name="battery" rx="battery" value={100} size={14} />
      </div>
      <div target="editable">
        <input slot="1" name="slot_1" />
        <button tx="token::next">Next</button>
      </div>
    </flip-card>
  </div>
);

void db;
void found;
void one;
void compacted;
void demo;
void logic;
void el;
const mb = new DanpheWeb.ModbusBridge({
  transport: { type: 'tcp', host: '127.0.0.1', port: 502 },
  slaveId: 1,
  registers: [
    { reg: 50050, fc: 3, address: 0, type: 'uint16', scale: 0.1 },
    { reg: 50060, unitId: 2, fc: 1, kind: 'coil', address: 0, writeFc: 15 },
    { reg: 50062, fc: 3, address: 10, type: 'float32', wordOrder: 'CDAB' }
  ],
  onRegister: (reg: number, val: number) => { void reg; void val; }
});
void mb;
void DanpheWeb;
