/**
 * cli/commands/init.js
 * Danphe-Native Pro
 *
 * Scaffolds a multi-file Danphe-Native Pro project with pages/, components/, and app.jsx.
 * 100% Zero-Regex, Zero-JSON runtime. Strictly <= 200 lines.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { slugifyAppId } = require('../config');

function runInit(args = []) {
    const projectName = args[0] || 'danphe-app';
    const targetDir = path.resolve(process.cwd(), projectName);

    if (fs.existsSync(targetDir) && fs.existsSync(path.join(targetDir, 'app.jsx'))) {
        console.error(`❌ Project already exists at: ${targetDir}`);
        process.exit(1);
    }

    const pagesDir = path.join(targetDir, 'pages');
    const componentsDir = path.join(targetDir, 'components');
    fs.mkdirSync(pagesDir, { recursive: true });
    fs.mkdirSync(componentsDir, { recursive: true });

    const appJsx = `import Header from './components/Header.jsx';
import HomePage from './pages/HomePage.jsx';
import SensorsPage from './pages/SensorsPage.jsx';
import MediaPage from './pages/MediaPage.jsx';

const route = reg('nav { home, sensors, media }');

export default function App() {
  return (
    <div className="w-full h-full bg-slate-900 p-4 flex-col gap-3">
      <Header />

      <div rx={route.home} className="flex-1">
        <HomePage />
      </div>

      <div rx={route.sensors} className="flex-1 hidden">
        <SensorsPage />
      </div>

      <div rx={route.media} className="flex-1 hidden">
        <MediaPage />
      </div>

      <div className="flex-row gap-2 pt-2 border-t border-slate-700">
        <button tx="NAV:HOME" className="flex-1 bg-sky-600 py-3 rounded-lg items-center">
          <span className="text-white font-bold text-xs">Home</span>
        </button>
        <button tx="NAV:SENSORS" className="flex-1 bg-emerald-600 py-3 rounded-lg items-center">
          <span className="text-white font-bold text-xs">Sensors</span>
        </button>
        <button tx="NAV:MEDIA" className="flex-1 bg-purple-600 py-3 rounded-lg items-center">
          <span className="text-white font-bold text-xs">Media</span>
        </button>
      </div>
    </div>
  );
}
`;

    const headerJsx = `export default function Header() {
  return (
    <div className="flex-col gap-1">
      <h1 className="text-2xl font-bold text-white">Danphe-Native Pro</h1>
      <p className="text-xs text-slate-400">Pure Native • Zero JSON • Zero Regex</p>
      <div className="flex-row gap-2 mt-1">
        <span className="text-xs text-emerald-400">Battery:</span>
        <span rx={Battery.level} className="text-xs text-emerald-300">--</span>
        <span className="text-xs text-slate-500">%</span>
      </div>
    </div>
  );
}
`;

    const homePageJsx = `export default function HomePage() {
  return (
    <div className="flex-col gap-4">
      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-2">
        <h2 className="text-lg font-bold text-white">Welcome</h2>
        <p className="text-sm text-slate-400">Edit pages/HomePage.jsx to get started.</p>
        <p className="text-xs text-slate-500">Native UI powered by 16-bit Titan registers.</p>
      </div>

      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-3">
        <h3 className="text-sm font-bold text-slate-300">Quick Actions</h3>
        <div className="flex-row gap-2">
          <button tx="TORCH:TOGGLE" className="flex-1 bg-yellow-600 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">Torch</span>
          </button>
          <button tx="VIB:PULSE" className="flex-1 bg-pink-600 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">Vibrate</span>
          </button>
        </div>
      </div>
    </div>
  );
}
`;

    const sensorsPageJsx = `export default function SensorsPage() {
  return (
    <div className="flex-col gap-3">
      <h2 className="text-lg font-bold text-white">Sensors</h2>

      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-2">
        <div className="flex-row gap-2">
          <span className="text-xs text-slate-400">Battery Level:</span>
          <span rx={Battery.level} className="text-xs text-emerald-300 font-bold">--</span>
        </div>
        <div className="flex-row gap-2">
          <span className="text-xs text-slate-400">Temperature:</span>
          <span rx={Battery.temp} className="text-xs text-orange-300 font-bold">--</span>
        </div>
        <div className="flex-row gap-2">
          <span className="text-xs text-slate-400">Voltage:</span>
          <span rx={Battery.voltage} className="text-xs text-cyan-300 font-bold">--</span>
        </div>
      </div>

      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-2">
        <div className="flex-row gap-2">
          <span className="text-xs text-slate-400">Light (lux):</span>
          <span rx={Sensor.light} className="text-xs text-yellow-300 font-bold">--</span>
        </div>
        <div className="flex-row gap-2">
          <span className="text-xs text-slate-400">Proximity:</span>
          <span rx={Sensor.proximity} className="text-xs text-blue-300 font-bold">--</span>
        </div>
      </div>
    </div>
  );
}
`;

    const mediaPageJsx = `export default function MediaPage() {
  return (
    <div className="flex-col gap-3">
      <h2 className="text-lg font-bold text-white">Media</h2>

      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-3">
        <h3 className="text-sm font-bold text-slate-300">Camera</h3>
        <div className="flex-row gap-2">
          <button tx="CAMERA:OPEN" className="flex-1 bg-sky-600 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">Open Camera</span>
          </button>
          <button tx="CAMERA:CAPTURE" className="flex-1 bg-red-600 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">Capture</span>
          </button>
        </div>
      </div>

      <div className="bg-slate-800 p-4 rounded-xl flex-col gap-3">
        <h3 className="text-sm font-bold text-slate-300">Torch</h3>
        <div className="flex-row gap-2">
          <button tx="TORCH:ON" className="flex-1 bg-amber-500 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">ON</span>
          </button>
          <button tx="TORCH:OFF" className="flex-1 bg-slate-600 py-3 rounded-lg items-center">
            <span className="text-white font-bold text-xs">OFF</span>
          </button>
        </div>
      </div>
    </div>
  );
}
`;

    const configJs = `/**
 * danphe.config.js
 * Danphe-Native Pro project config (single source of truth).
 */
module.exports = {
  appName: ${JSON.stringify(projectName)},
  appId: ${JSON.stringify(slugifyAppId(projectName))},
  version: '1.0.0',
  versionCode: 1,
  entry: 'app.jsx',
  outDir: 'dist',
  icon: '',
  splash: {
    background: '#0F172A',
    logo: ''
  },
  dev: {
    port: ${9100 + ((Array.from(projectName).reduce((h, c) => ((h * 31 + c.charCodeAt(0)) & 0xFFFF), 7) % 40) * 2)},
    host: ''
  },
  build: {
    release: false,
    telecom: false,
    wake: false,
    fcm: false
  },
  push: {
    googleServices: './google-services.json'
  },
  rail: {
    right: true
  }
};
`;

    const packageJson = `{
  "name": ${JSON.stringify(projectName)},
  "version": "1.0.0",
  "private": true,
  "description": "A Danphe-Native Pro application",
  "scripts": {
    "dev": "danphe-pro dev app.jsx",
    "build": "danphe-pro build app.jsx",
    "apk": "danphe-pro apk app.jsx"
  }
}
`;

    const envExample = `# Danphe-Native Pro — Google FCM & Push Configuration
# 1) Copy to .env (never commit secrets)
# 2) Drop Firebase google-services.json in project root (or set custom path below)
GOOGLE_SERVICES_JSON=./google-services.json

# Server-side push sender only (never bundled into APK)
FCM_PROJECT_ID=
FCM_SERVICE_ACCOUNT=./service-account.json
`;

    const gitignore = `node_modules/
dist/
*.apk
*.aab
*.dolp
.env
service-account.json
`;

    fs.writeFileSync(path.join(targetDir, 'app.jsx'), appJsx, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'danphe.config.js'), configJs, 'utf8');
    fs.writeFileSync(path.join(targetDir, 'package.json'), packageJson, 'utf8');
    fs.writeFileSync(path.join(targetDir, '.env.example'), envExample, 'utf8');
    fs.writeFileSync(path.join(targetDir, '.gitignore'), gitignore, 'utf8');
    fs.writeFileSync(path.join(componentsDir, 'Header.jsx'), headerJsx, 'utf8');
    fs.writeFileSync(path.join(pagesDir, 'HomePage.jsx'), homePageJsx, 'utf8');
    fs.writeFileSync(path.join(pagesDir, 'SensorsPage.jsx'), sensorsPageJsx, 'utf8');
    fs.writeFileSync(path.join(pagesDir, 'MediaPage.jsx'), mediaPageJsx, 'utf8');

    const jsconfig = `{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "jsx": "preserve",
    "checkJs": false
  },
  "include": ["*.jsx", "pages/**/*.jsx", "components/**/*.jsx", "types/**/*.d.ts"]
}
`;
    fs.writeFileSync(path.join(targetDir, 'jsconfig.json'), jsconfig, 'utf8');

    const typesDir = path.join(targetDir, 'types');
    fs.mkdirSync(typesDir, { recursive: true });
    const typesSrc = path.resolve(__dirname, '../../types/index.d.ts');
    if (fs.existsSync(typesSrc)) {
        fs.copyFileSync(typesSrc, path.join(typesDir, 'danphe-native-pro.d.ts'));
    }

    console.log('🎉 Danphe-Native Pro project created!\n');
    console.log(`   📁 ${targetDir}/`);
    console.log('   ├── app.jsx              (Root: import + route + nav)');
    console.log('   ├── danphe.config.js     (Project config: appId/port/build/push)');
    console.log('   ├── .env.example         (Google FCM & server push env template)');
    console.log('   ├── .gitignore           (Protects .env & service-account.json)');
    console.log('   ├── package.json');
    console.log('   ├── jsconfig.json         (IDE auto-suggest)');
    console.log('   ├── types/');
    console.log('   ├── components/');
    console.log('   │   └── Header.jsx');
    console.log('   └── pages/');
    console.log('       ├── HomePage.jsx');
    console.log('       ├── SensorsPage.jsx');
    console.log('       └── MediaPage.jsx\n');
    console.log('Next steps:');
    console.log(`   cd ${projectName}`);
    console.log('   danphe-pro dev        → Live hotpatch (danphe.config.js अनुसार)');
    console.log('   danphe-pro build      → .dolp binary');
    console.log('   danphe-pro apk        → Android APK\n');
}

module.exports = runInit;
