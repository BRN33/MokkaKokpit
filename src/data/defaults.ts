import {
  FuelLog,
  MaintenanceItem,
  QuickContact,
  SavedDestination,
  VehicleProfile,
} from '../types';

const BASE_URL = import.meta.env.BASE_URL;

export const MOKKA_IMAGES = {
  heroStudio: `${BASE_URL}src/assets/images/mokka_black_red_gs_1798611728357.jpg`,
  purePanel: `${BASE_URL}src/assets/images/mokka_pure_panel_1798197883864.jpg`,
  routeNight: `${BASE_URL}src/assets/images/mokka_route_night_1798197884084.jpg`,
} as const;

export const DEFAULT_PROFILE: VehicleProfile = {
  model: '2024 Opel Mokka',
  trim: 'GS 1.2 Turbo EAT8',
  powertrain: 'benzin',
  plate: 'Plaka Giriniz',
  color: 'Siyah / Kırmızı Çıtalı (GS)',
  odometerKm: 18420,
  frontTireBar: '2.4',
  rearTireBar: '2.2',
  servicePhone: '',
  insuranceNote: '',
  speedLimitAlertKmh: 130,
};

export const DEFAULT_FUEL_LOGS: FuelLog[] = [
  {
    id: 'sample-1',
    date: '2026-10-12',
    odometerKm: 17120,
    amount: 36.4,
    totalCost: 1620,
    station: 'Shell (Örnek Kayıt)',
    fullTank: true,
  },
  {
    id: 'sample-2',
    date: '2026-11-04',
    odometerKm: 17650,
    amount: 34.8,
    totalCost: 1580,
    station: 'OPET (Örnek Kayıt)',
    fullTank: true,
  },
  {
    id: 'sample-3',
    date: '2026-11-28',
    odometerKm: 18190,
    amount: 35.1,
    totalCost: 1615,
    station: 'Petrol Ofisi (Örnek Kayıt)',
    fullTank: true,
  },
];

export const DEFAULT_MAINTENANCE: MaintenanceItem[] = [
  {
    id: 'm-periodic',
    title: 'Periyodik Bakım (Yağ ve Filtreler)',
    category: 'periyodik',
    intervalKm: 15000,
    lastDoneKm: 15000,
    lastDoneDate: '2025-11-10',
    notes: 'Motor yağı, yağ/hava/polen filtresi ve genel kontrol. 2024 Mokka için standart 15.000 km veya 12 ay.',
    completed: false,
  },
  {
    id: 'm-tires',
    title: 'Lastik Basınç ve Diş Kontrolü',
    category: 'lastik',
    intervalKm: 5000,
    lastDoneKm: 15500,
    notes: 'Soğuk lastikte ön 2.4 bar, arka 2.2 bar (yüklü kullanımda etiket değerini kontrol edin).',
    completed: false,
  },
  {
    id: 'm-brake-fluid',
    title: 'Fren Hidroliği ve Balata Kontrolü',
    category: 'guvenlik',
    dueDate: '2027-06-15',
    notes: 'Her 2 yılda bir fren hidroliği değişimi ve ön/arka balata kalınlığı kontrolü önerilir.',
    completed: false,
  },
  {
    id: 'm-tuv',
    title: 'TÜVTÜRK Araç Muayenesi',
    category: 'evrak',
    dueDate: '2027-08-20',
    notes: 'Binek araçlarda ilk muayene 3 yıl sonunda yapılır. Tarihini ruhsattan güncelleyin.',
    completed: false,
  },
  {
    id: 'm-insurance',
    title: 'Trafik Sigortası ve Kasko Yenileme',
    category: 'evrak',
    dueDate: '2027-01-18',
    notes: 'Poliçe bitiş tarihinden önce yenileme teklifi almayı unutmayın.',
    completed: false,
  },
];

export const DEFAULT_DESTINATIONS: SavedDestination[] = [
  {
    id: 'dest-service',
    name: 'Opel Yetkili Servis',
    address: 'Opel Yetkili Servis',
    category: 'servis',
  },
  {
    id: 'dest-fuel',
    name: 'En Yakın Akaryakıt İstasyonu',
    address: 'akaryakıt istasyonu',
    category: 'favori',
  },
  {
    id: 'dest-charge',
    name: 'En Yakın Şarj İstasyonu',
    address: 'elektrikli araç şarj istasyonu',
    category: 'favori',
  },
];

export const DEFAULT_CONTACTS: QuickContact[] = [
  {
    id: 'c-emergency',
    name: 'Acil Çağrı Merkezi',
    role: 'Ambulans · Polis · İtfaiye',
    phone: '112',
  },
  {
    id: 'c-opel-assist',
    name: 'Opel Yol Yardım',
    role: '7/24 Asistans Hattı (TR)',
    phone: '4446735',
  },
];

export const ANDROID_AUTO_STARTER_SNIPPET = `<!-- AndroidManifest.xml (Android for Cars App Library) -->
<uses-feature android:name="android.hardware.type.automotive" android:required="false" />
<meta-data
    android:name="com.google.android.gms.car.application"
    android:resource="@xml/automotive_app_desc" />

<service
    android:name=".MokkaCarAppService"
    android:exported="true">
    <intent-filter>
        <action android:name="androidx.car.app.CarAppService" />
        <category android:name="androidx.car.app.category.POI" />
    </intent-filter>
</service>`;
