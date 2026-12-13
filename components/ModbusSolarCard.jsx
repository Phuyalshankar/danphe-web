export default function ModbusSolarCard() {
  return (
    <div className="w-full card glass glow p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl filled fx-neon flex items-center justify-center">
            <icon name="lightning_zap" size={18} />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-black uppercase tracking-wider text-white">Modbus Solar (ESP8266)</span>
            <span className="text-[10px] text-slate-400 font-mono">RTU Slave 1 • USB Serial • Poll 2s</span>
          </div>
        </div>
        <span className="badge fx-aqua font-mono font-bold">LIVE</span>
      </div>

      {/* Live Modbus registers (Titan regs 50050..50057, pushed by ModbusBridge) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">PV Voltage</span>
          <span className="flex items-baseline gap-1">
            <span rx="50050" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">V</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">PV Current</span>
          <span className="flex items-baseline gap-1">
            <span rx="50051" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">A</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Power</span>
          <span className="flex items-baseline gap-1">
            <span rx="50052" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">W</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Battery SOC</span>
          <span className="flex items-baseline gap-1">
            <span rx="50053" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">%</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Grid Voltage</span>
          <span className="flex items-baseline gap-1">
            <span rx="50054" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">V</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Temperature</span>
          <span className="flex items-baseline gap-1">
            <span rx="50055" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">°C</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Energy</span>
          <span className="flex items-baseline gap-1">
            <span rx="50056" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">Wh</span>
          </span>
        </div>
        <div className="card outlined fx-glass p-3 flex flex-col items-center gap-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Setpoint</span>
          <span className="flex items-baseline gap-1">
            <span rx="50057" className="text-xl font-black text-white font-mono">0</span>
            <span className="text-[10px] text-slate-400 font-bold">W</span>
          </span>
        </div>
      </div>

      <p className="text-[11px] text-slate-400 font-mono">Live via ModbusBridge RTU poll — values stay 0 until a Modbus config is loaded (DANPHE_MODBUS_CONFIG). Firmware: examples/modbus-esp8266-slave/</p>
    </div>
  );
}
