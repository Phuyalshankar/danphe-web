export default function FlipItemsCard() {
  return (
    <div className="w-full card glass glow p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl filled fx-holo flex items-center justify-center">
            <icon name="sparkles_magic" size={18} />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-black uppercase tracking-wider text-white">Flip CRUD (TitanDB)</span>
            <span className="text-[10px] text-slate-400 font-mono">Tap card to flip • Mirror / Editable • Save/Delete</span>
          </div>
        </div>
        <button target="add" data-col="items" className="filled fx-aqua sm glow cursor-pointer flex items-center gap-1.5" style={{ whiteSpace: 'nowrap' }}>
          <icon name="plus" size={14} />
          <span className="font-bold text-xs">Add</span>
        </button>
      </div>

      {/* Flip collection: first child is the hydration template (front = mirror, back = editable) */}
      <div collection="items" className="space-y-3">
        <flip-card className="w-full card outlined p-4">
          <div target="mirror" className="flex flex-col gap-1">
            <span slot="1" className="text-sm font-black text-white">Item</span>
            <span slot="2" className="text-xs text-slate-300"></span>
            <span slot="4" className="badge fx-aqua w-fit"></span>
            <button target="flip" className="filled fx-neon sm glow cursor-pointer w-fit mt-2" style={{ whiteSpace: 'nowrap' }}>
              <span className="font-bold text-xs">Edit</span>
            </button>
          </div>
          <div target="editable" className="flex flex-col gap-2">
            <input slot="1" name="slot_1" placeholder="नाम" className="w-full card outlined p-2.5 text-white text-sm rounded-xl" />
            <input slot="2" name="slot_2" placeholder="category" className="w-full card outlined p-2.5 text-white text-sm rounded-xl" />
            <input slot="4" name="slot_4" placeholder="price" className="w-full card outlined p-2.5 text-white text-sm rounded-xl" />
            <div className="flex gap-2 pt-1">
              <button target="save" className="filled fx-neon sm glow cursor-pointer flex items-center gap-1.5" style={{ whiteSpace: 'nowrap' }}>
                <icon name="save" size={14} /> <span className="font-bold text-xs">Save</span>
              </button>
              <button target="flip" className="filled fx-aqua sm glow cursor-pointer" style={{ whiteSpace: 'nowrap' }}>
                <span className="font-bold text-xs">Cancel</span>
              </button>
              <button target="delete" className="filled fx-flare sm glow cursor-pointer" style={{ whiteSpace: 'nowrap' }}>
                <span className="font-bold text-xs">Delete</span>
              </button>
            </div>
          </div>
        </flip-card>
      </div>

      <p className="text-[11px] text-slate-400 font-mono">Front = mirror (read-only) • Tap card to flip • Save writes to TitanDB (titan_data.wal) • Delete asks confirm</p>
    </div>
  );
}
