import HomePage from './pages/HomePage';
import SettingsPage from './pages/SettingsPage';

// 🧭 रुट तथा नेभिगेसन स्लट परिभाषा (Unified Navigation Slots)
export const nav = reg('nav:: home, settings');

export default function App() {
  return (
    <div id="app-root-container" className="min-h-screen w-full flex flex-col font-sans">
      
      {/* 🐬 DolphinCSS Clean Responsive Web Navbar with Frosted Glass Blur */}
      <header className="w-full card glass sticky top-0 z-50 p-3" style={{ borderRadius: '0px 0px 20px 20px', borderTop: 'none' }}>
        <div className="max-w-4xl mx-auto px-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3" style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div className="w-10 h-10 rounded-xl filled fx-crystal glow flex items-center justify-center text-white flex-shrink-0">
              <icon name="mountain_peak" size={20} />
            </div>
            <div className="flex flex-col" style={{ minWidth: 0 }}>
              <span className="text-sm font-black tracking-tight text-white flex flex-wrap items-center gap-2" style={{ minWidth: 0 }}>
                Danphe Web
                <span className="badge fx-holo" style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                  DolphinCSS 2.0 • सगरमाथा वालपेपर
                </span>
              </span>
              <span className="block text-[11px] text-slate-300" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Pure Hardware-Mapped Web Architecture
              </span>
            </div>
          </div>

          {/* Web Navigation Controls via DolphinCSS Semantic Classes */}
          <nav className="flex items-center gap-2 flex-shrink-0">
            <button
              tx={nav.home}
              className="filled fx-neon sm glow cursor-pointer flex items-center gap-1.5"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              <icon name="home" size={16} />
              <span>गृहपृष्ठ</span>
            </button>
            <button
              tx={nav.settings}
              className="filled fx-aurora sm glow cursor-pointer flex items-center gap-1.5"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              <icon name="settings" size={16} />
              <span>सेटिङ</span>
            </button>
          </nav>
        </div>
      </header>

      {/* 🧭 Centered Web Viewport Container */}
      <main className="flex-1 w-full max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <div page={nav.home}>
          <HomePage />
        </div>
        <div page={nav.settings}>
          <SettingsPage />
        </div>
      </main>

      {/* 🦶 Clean Web Footer */}
      <footer className="w-full py-6 text-center text-xs text-white/80 font-medium">
        Danphe Web Platform • DolphinCSS 2.0 Himalayan Gradient • Zero Virtual DOM
      </footer>

    </div>
  );
}
