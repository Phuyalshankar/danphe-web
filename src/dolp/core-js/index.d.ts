/**
 * index.d.ts
 * Danphe-Native Pro TypeScript Type Definitions
 *
 * Provides 100% full IDE auto-suggest, autocomplete, and documentation tooltips
 * for Hardware, Sensors, Camera, Torch, Audio, Permissions, Storage, File I/O, Navigation, and Intents.
 */

export interface RegisterCell<T = any> {
    readonly name: string;
    readonly reg: number;
    readonly slot: number;
    readonly type: number;
    value: T;

    /**
     * Transmit value over the Titan-Bus highway with auto type-clamping.
     * @param value - Typed primitive or binary value
     */
    tx(value: T): this;

    /**
     * Reactive subscription to incoming register updates.
     * @param callback - Event listener callback
     * @returns Unsubscribe function
     */
    rx(callback: (value: T) => void): () => void;
}

export interface FileNode {
    readonly _reg: number;
    readonly _name: string;
    opCode: RegisterCell<number>;
    fileId: RegisterCell<number>;
    size: RegisterCell<number>;
    path: RegisterCell<string>;
    result: RegisterCell<number>;

    /**
     * Open a file by system path or URI (triggers 0x0360:0 = 1).
     * @param filePath - Local file system path or content:// URI
     */
    open(filePath: string): void;

    /**
     * Read a file by its 32-bit FNV-1a hash ID (triggers 0x0360:0 = 2).
     * @param fileId - 32-bit integer file identifier
     */
    read(fileId: number): void;

    /**
     * Write/reserve a file buffer by ID and byte size (triggers 0x0360:0 = 3).
     * @param fileId - 32-bit integer file identifier
     * @param byteSize - Total file size in bytes
     */
    write(fileId: number, byteSize: number): void;

    /**
     * Delete a cached file by ID (triggers 0x0360:0 = 4).
     * @param fileId - 32-bit integer file identifier
     */
    delete(fileId: number): void;
}

export interface StorageModule {
    readonly _reg: number;
    readonly _name: string;
    File: FileNode;
    KV: {
        ctrl: { opCode: RegisterCell<number>; targetBank: RegisterCell<number>; status: RegisterCell<number>; error: RegisterCell<number> };
        key: { hash: RegisterCell<number>; len: RegisterCell<number>; strPtr: RegisterCell<number> };
        val: { type: RegisterCell<number>; intVal: RegisterCell<number>; len: RegisterCell<number>; dataPtr: RegisterCell<number> };
    };
    WAL: {
        ctrl: { state: RegisterCell<number>; flush: RegisterCell<number>; checkpoint: RegisterCell<number>; autoSyncMs: RegisterCell<number> };
        metrics: { logSizeKb: RegisterCell<number>; txCount: RegisterCell<number>; unsyncedBytes: RegisterCell<number> };
    };
    Keystore: {
        opCode: RegisterCell<number>;
        keyAliasId: RegisterCell<number>;
        authRequired: RegisterCell<number>;
        status: RegisterCell<number>;
    };
}

export interface IntentModule {
    readonly _reg: number;
    readonly _name: string;
    User: {
        view: RegisterCell<string>;
        send: RegisterCell<string>;
        sendTo: RegisterCell<string>;
        dial: RegisterCell<string>;
        call: RegisterCell<string>;
        search: RegisterCell<string>;
    };
    Media: {
        imageCapture: RegisterCell<string>;
        videoCapture: RegisterCell<string>;
        getContent: RegisterCell<string>;
        pickContact: RegisterCell<string>;
    };
    Settings: {
        settings: RegisterCell<number>;
        wifi: RegisterCell<number>;
        bluetooth: RegisterCell<number>;
        appDetails: RegisterCell<number>;
        location: RegisterCell<number>;
    };
    Broadcast: {
        screenOn: RegisterCell<number>;
        screenOff: RegisterCell<number>;
        powerConnected: RegisterCell<number>;
        powerDisconnected: RegisterCell<number>;
        batteryLow: RegisterCell<number>;
    };

    /** Open a document, web URL, or geo URI in external app */
    view(uri: string): void;
    /** Open a document or file by path / URI */
    openFile(uri: string): void;
    /** Open Android system share sheet */
    send(text: string): void;
    /** Open Android system share sheet (alias) */
    share(text: string): void;
    /** Open phone dialer with number */
    dial(phoneNumber: string): void;
    /** Initiate direct phone call */
    call(phoneNumber: string): void;
    /** Open Android System File & Document Picker */
    pickFile(mimeType?: string): void;
    /** Trigger system camera to capture photo */
    captureImage(): void;
    /** Trigger system camera to record video */
    captureVideo(): void;
}

export interface PermissionNode {
    readonly _reg: number;
    readonly _name: string;
    readonly manifest: string;
    status: RegisterCell<number>;
    request: RegisterCell<number>;
    result: RegisterCell<number>;
    rationale: RegisterCell<number>;
    /** Trigger native system permission request prompt dialog */
    requestPrompt(): void;
}

export interface PermissionModule {
    readonly _reg: number;
    readonly _name: string;
    Camera: PermissionNode;
    RecordAudio: PermissionNode;
    FineLocation: PermissionNode;
    CoarseLocation: PermissionNode;
    BackgroundLocation: PermissionNode;
    MediaImages: PermissionNode;
    MediaVideo: PermissionNode;
    MediaAudio: PermissionNode;
    PostNotifications: PermissionNode;
    BluetoothScan: PermissionNode;
    BluetoothConnect: PermissionNode;
    BodySensors: PermissionNode;
    ReadContacts: PermissionNode;
    CallPhone: PermissionNode;
    SendSms: PermissionNode;
    ManageStorage: PermissionNode;
}

export interface NavigationModule {
    readonly _reg: number;
    readonly _name: string;
    Ctrl: { cmd: RegisterCell<number>; targetId: RegisterCell<number> };
    State: { current: RegisterCell<number>; depth: RegisterCell<number> };
    push(screenReg: number): void;
    pop(): void;
    replace(screenReg: number): void;
    reset(): void;
}

export interface HardwareModule {
    Camera: { state: RegisterCell<number>; facing: RegisterCell<number>; flash: RegisterCell<number>; fps: RegisterCell<number>; zoom: RegisterCell<number> };
    Audio: { micMute: RegisterCell<number>; volume: RegisterCell<number>; speakerVol?: RegisterCell<number>; headset: RegisterCell<number>; record: RegisterCell<number> };
    Torch: { state: RegisterCell<number>; strength: RegisterCell<number> };
    Haptic: { pulse: RegisterCell<number>; pulseMs?: RegisterCell<number>; effect: RegisterCell<number>; amplitude: RegisterCell<number> };
    Display: { brightness: RegisterCell<number>; autoBright: RegisterCell<number>; refreshRate: RegisterCell<number>; orientation: RegisterCell<number> };
    Battery: { health: RegisterCell<number>; level: RegisterCell<number>; charging: RegisterCell<number>; temp: RegisterCell<number>; voltage: RegisterCell<number> };
    Biometrics: { available: RegisterCell<number>; trigger: RegisterCell<number>; result: RegisterCell<number> };
    Wifi: { state: RegisterCell<number>; rssi: RegisterCell<number>; ssid: RegisterCell<string> };
    Bluetooth: { state: RegisterCell<number>; scan: RegisterCell<number>; devices: RegisterCell<number> };
    Location: { power: RegisterCell<number>; lat: RegisterCell<number>; latitude?: RegisterCell<number>; lng: RegisterCell<number>; longitude?: RegisterCell<number>; alt: RegisterCell<number>; speed: RegisterCell<number>; bearing: RegisterCell<number> };
    NFC: { state: RegisterCell<number>; tagDetect: RegisterCell<number> };
    Cellular: { state: RegisterCell<number>; signal: RegisterCell<number>; networkType: RegisterCell<number> };
    Ethernet: { state: RegisterCell<number> };
    Hotspot: { state: RegisterCell<number>; clients: RegisterCell<number> };

    Vehicle: {
        power: RegisterCell<number>;
        speed: RegisterCell<number>;
        rpm: RegisterCell<number>;
        soc: RegisterCell<number>;
        gear: RegisterCell<number>;
        indicator: RegisterCell<number>;
        headlight: RegisterCell<number>;
        odometer: RegisterCell<number>;
    };
    VehicleClimate: { power: RegisterCell<number>; driverTemp: RegisterCell<number>; passTemp: RegisterCell<number>; fanSpeed: RegisterCell<number> };
    VehicleDoors: { driverDoor: RegisterCell<number>; passDoor: RegisterCell<number>; trunk: RegisterCell<number>; frunk: RegisterCell<number> };
    VehicleTires: { fl: RegisterCell<number>; fr: RegisterCell<number>; rl: RegisterCell<number>; rr: RegisterCell<number> };
    VehicleCharging: { plug: RegisterCell<number>; charging: RegisterCell<number>; powerKw: RegisterCell<number>; timeRemain: RegisterCell<number> };

    ThermalPrinter: { status: RegisterCell<number>; cut: RegisterCell<number> };
    BarcodeScanner: { trigger: RegisterCell<number>; event: RegisterCell<number> };
    CashDrawer: { openPulse: RegisterCell<number>; state: RegisterCell<number> };
    SerialPort: { state: RegisterCell<number>; baudRate: RegisterCell<number> };

    Accelerometer: SensorModule['Accelerometer'];
    Gyroscope: SensorModule['Gyroscope'];
    Gravity: SensorModule['Gravity'];
    LinearAcceleration: SensorModule['LinearAcceleration'];
    RotationVector: SensorModule['RotationVector'];
    StepCounter: SensorModule['StepCounter'];
    StepDetector: SensorModule['StepDetector'];
    HeartRate: SensorModule['HeartRate'];
    SpO2: SensorModule['SpO2'];
    WristTilt: SensorModule['WristTilt'];
    MagneticField: SensorModule['MagneticField'];
    Light: SensorModule['Light'];
    Proximity: SensorModule['Proximity'];
    Pressure: SensorModule['Pressure'];
    Temperature: SensorModule['Temperature'];
    Humidity: SensorModule['Humidity'];

    Sensor: SensorModule;
    Hardware: HardwareModule;
}

export interface SensorModule {
    Accelerometer: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number> };
    Gyroscope: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number> };
    Gravity: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number> };
    LinearAcceleration: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number> };
    RotationVector: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number>; w: RegisterCell<number> };
    StepCounter: { power: RegisterCell<number>; steps: RegisterCell<number> };
    StepDetector: { power: RegisterCell<number>; detected: RegisterCell<number> };
    HeartRate: { power: RegisterCell<number>; bpm: RegisterCell<number>; contact: RegisterCell<number> };
    SpO2: { power: RegisterCell<number>; val: RegisterCell<number> };
    WristTilt: { power: RegisterCell<number>; tilt: RegisterCell<number> };
    MagneticField: { power: RegisterCell<number>; x: RegisterCell<number>; y: RegisterCell<number>; z: RegisterCell<number> };
    Light: { power: RegisterCell<number>; lux: RegisterCell<number> };
    Proximity: { power: RegisterCell<number>; state: RegisterCell<number>; near?: RegisterCell<number>; distance: RegisterCell<number> };
    Pressure: { power: RegisterCell<number>; hPa: RegisterCell<number> };
    Temperature: { power: RegisterCell<number>; celsius: RegisterCell<number> };
    Humidity: { power: RegisterCell<number>; percentage: RegisterCell<number> };
}

/**
 * Primary Declarative 16-Bit Register API.
 * Turns DSL syntax, entity descriptors, or hardware keywords into reactive variables.
 */
export interface MediaFileModule {
    /** Audio record/play control register (0x0747: 1=Record, 2=StopRec, 3=Play, 4=Pause, 5=StopPlay) */
    ctrl: RegisterCell<number>;
    /** Audio file path or HTTP/HTTPS stream URI (0x0748) */
    uri: RegisterCell<string>;
}

export interface ScrollTelemetryModule {
    /** Current vertical scroll offset in dp (0x4500) */
    yDp: RegisterCell<number>;
    /** Maximum scrollable vertical offset in dp (0x4502) */
    maxYDp: RegisterCell<number>;
    /** Viewport height in dp (0x4503) */
    viewportHDp: RegisterCell<number>;
    /** Scroll progress percentage 0-100 (0x4504) */
    progressPct: RegisterCell<number>;
    /** Auto-scroll target command in dp (0x4506) */
    autoScrollDp: RegisterCell<number>;
}

export interface HttpSisoModule {
    /** HTTP request URL register */
    url: RegisterCell<string>;
    /** HTTP response / status register */
    status: RegisterCell<number>;
    /** Trigger GET/POST SISO binary bridge */
    method: RegisterCell<string>;
}

export interface NotificationModule {
    /** Notification title register */
    title: RegisterCell<string>;
    /** Notification body register */
    body: RegisterCell<string>;
    /** Trigger local or push notification */
    trigger: RegisterCell<number>;
}

export interface RegFunction {
    <T = Record<string, RegisterCell>>(dslString: string, baseAddressOverride?: number): T;
    <T = Record<string, RegisterCell>>(entityDescriptor: any, baseAddressOverride?: number): T;
    (hardwareNode: any): any;

    /** Samsung / Android Hardware Peripherals */
    hardware: HardwareModule;
    /** Motion and Environmental Sensors */
    sensor: SensorModule;
    /** Flashlight / Torch Controller (0x0103) */
    torch: HardwareModule['Torch'];
    /** Camera Controller (0x0101) */
    camera: HardwareModule['Camera'];
    /** Audio Controller (0x0102) */
    audio: HardwareModule['Audio'];
    /** Battery Status & Metrics (0x0106) */
    battery: HardwareModule['Battery'];
    /** GPS Location Provider (0x0163) */
    location: HardwareModule['Location'];
    /** 3-Axis Accelerometer (0x0121) */
    accelerometer: SensorModule['Accelerometer'];
    /** 3-Axis Gyroscope (0x0122) */
    gyroscope: SensorModule['Gyroscope'];
    /** Pedometer Step Counter (0x0126) */
    stepCounter: SensorModule['StepCounter'];
    /** Ambient Light Sensor (0x0143) */
    light: SensorModule['Light'];
    /** Proximity Sensor (0x0142) */
    proximity: SensorModule['Proximity'];

    /** Local Storage, WAL & File I/O Engine (0x0300 - 0x0360) */
    storage: StorageModule;
    /** First-Class File I/O Controller (0x0360) */
    file: FileNode;
    /** Android Intents & System Actions (0x0180) */
    intent: IntentModule;
    /** Android Runtime Permissions (0x0200) */
    permission: PermissionModule;
    /** Navigation Stack & Screen Router (0x0500) */
    nav: NavigationModule;
    navigation: NavigationModule;
    /** Audio File Recorder (.m4a) & MediaPlayer (0x0747 - 0x0748) */
    mediaFile: MediaFileModule;
    /** Root ScrollView Telemetry & Auto-Scroll (0x4500 - 0x4506) */
    scroll: ScrollTelemetryModule;
    /** Native HTTP + C++ JSON->SISO Bridge */
    http: HttpSisoModule;
    /** Local & Push Notification Driver */
    notification: NotificationModule;

    /** Open a document, web URL, or local file in external viewer */
    openFile(uri: string): void;
    /** Launch system file/document picker dialog */
    pickFile(mimeType?: string): void;
    /** Launch Android system share sheet */
    share(text: string): void;
    /** Open phone dialer with telephone number */
    dial(phoneNumber: string): void;

    /**
     * Pure Universal Dynamic Allocator:
     * Auto-assigns next 16-bit register address (0x8000+) on the fly for ANY custom entity name!
     * Examples:
     *   reg.product('title: string', 'price: float')
     *   reg.cart({ count: 'int', total: 'float' })
     *   reg.hospital_bed('roomNo: int', 'isOccupied: bool')
     */
    [dynamicEntityName: string]: ((...args: any[]) => Record<string, RegisterCell>) | any;
}

export const reg: RegFunction;
export const File: FileNode;
export const Storage: StorageModule;
export const Intent: IntentModule;
export const Permission: PermissionModule;
export const Navigation: NavigationModule;
export const Hardware: HardwareModule;
export const Sensor: SensorModule;

export const HardwareRegistry: any;
export const IntentRegistry: any;
export const StorageRegistry: any;
export const PermissionRegistry: any;
export const NavigationRegistry: any;
export const UserDefinedRegistry: any;
export const Tailwind12BankRegistry: any;
export const AnalogRegistry: any;
export const Analog: any;

export const TITAN_TYPE: {
    readonly RAW: 0;
    readonly INT16: 1;
    readonly UINT8: 2;
    readonly INT8: 3;
    readonly BOOL: 4;
    readonly UINT16: 5;
    readonly STRING: 6;
    readonly STREAM: 7;
    readonly ACTION: 8;
    readonly FLOAT32: 9;
    readonly INT32: 10;
};

export const memoryAllocator: any;
export const MEMORY_BANKS: any;
export const METADATA_SLOTS: any;
export const globalSymbolTable: any;
export const dataBus: any;
export const layoutBus: any;
export const DualBusProtocol: any;
export const BusType: any;
export const PacketOpcode: any;

export interface DanpheElementProps {
    /** Tailwind-compatible utility classes compiled to 24-byte binary headers */
    className?: string;
    /** Reactive register subscription (cell or address) */
    rx?: RegisterCell<any> | number | string;
    /** Transmit target register on user interaction */
    tx?: RegisterCell<any> | number | string;
    /** Value to transmit when tx triggers */
    val?: string | number | boolean;
    /** Official Danphe directive (e.g. "TOGGLE", "db:save", "sheet:open") — register-plan/12 */
    act?: string;
    /** @deprecated Legacy alias of `act`. Still accepted by the compiler and compiles identically; prefer `act`. */
    action?: string;
    /** Page index for conditional visibility with route rx */
    page?: number | string;
    /** Text or child elements */
    children?: any;
    /** Optional unique key */
    key?: string | number;
    /** @deprecated Web handlers are forbidden. Use `tx` + `act` instead (register-plan/12). */
    onClick?: never;
    /** @deprecated Web handlers are forbidden. Use `rx`/`tx` register binding instead (register-plan/12). */
    onChange?: never;
    /** Media / image / video source URI */
    src?: string;
    /** Input placeholder text */
    placeholder?: string;
    /** Input type (text, password, number, email) */
    type?: string;
    /** Input / option value */
    value?: string | number;
    /** Inline style fallback */
    style?: Record<string, any>;
    /** SVG path data */
    d?: string;
    /** SVG / container dimensions */
    width?: string | number;
    height?: string | number;
    viewBox?: string;
    fill?: string;
    stroke?: string;
    [prop: string]: any;
}

declare global {
    /** Global 16-bit Register DSL allocator */
    const reg: RegFunction;

    namespace JSX {
        interface Element {}
        interface IntrinsicElements {
            div: DanpheElementProps;
            appbar: DanpheElementProps;
            tabbar: DanpheElementProps;
            span: DanpheElementProps;
            p: DanpheElementProps;
            h1: DanpheElementProps;
            h2: DanpheElementProps;
            h3: DanpheElementProps;
            h4: DanpheElementProps;
            h5: DanpheElementProps;
            h6: DanpheElementProps;
            button: DanpheElementProps;
            input: DanpheElementProps;
            textarea: DanpheElementProps;
            img: DanpheElementProps;
            image: DanpheElementProps;
            video: DanpheElementProps;
            svg: DanpheElementProps;
            path: DanpheElementProps;
            hr: DanpheElementProps;
            a: DanpheElementProps;
            ul: DanpheElementProps;
            li: DanpheElementProps;
            label: DanpheElementProps;
            select: DanpheElementProps;
            option: DanpheElementProps;
        }
    }
}
