const route = reg('nav { cluster, diagnostics }');
const ev = reg('cluster { speedKmh, socPct, motorTempC, rangeKm }');

export default function App() {
  return (
    <div id="ev-cluster-root" className="min-h-screen w-full p-4 flex-col gap-3">
      <header className="glass p-3 rounded-xl border flex justify-between items-center">
        <span className="font-bold text-sky-300">DANPHE EV-100 · SISO Cockpit</span>
        <div className="flex gap-2">
          <button tx={route} val="cluster" className="btn px-3 py-1 rounded"><span>Cockpit</span></button>
          <button tx={route} val="diagnostics" className="btn px-3 py-1 rounded"><span>OBD-II Diag</span></button>
        </div>
      </header>

      <div rx={route} page="cluster" className="flex-col gap-3">
        <div className="grid grid-cols-3 gap-3">
          <gauge label="Speed (km/h)" value="0" rx={ev.speedKmh} min="0" max="160" />
          <gauge label="Battery SOC (%)" value="84" rx={ev.socPct} min="0" max="100" />
          <kpi title="Est. Range (km)" value="312" rx={ev.rangeKm} subtitle="Eco Mode" />
        </div>
      </div>

      <div rx={route} page="diagnostics" className="flex-col gap-3">
        <div className="glass p-3 rounded-xl border flex-col gap-2">
          <span className="font-bold text-white">Log DTC Fault Code</span>
          <schema-form entity="diag_codes" target="add" fields="dtc:text:DTC Code,subsystem:text:Subsystem,severity:text:Severity" submit="Record DTC" />
        </div>
        <data-table entity="diag_codes" editable="1" columns="id:ID,dtc:Code,subsystem:Subsystem,severity:Severity:left:1" />
      </div>
    </div>
  );
}
