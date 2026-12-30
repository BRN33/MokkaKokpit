export type TabId = 'kokpit' | 'seyir' | 'bakim' | 'telsiz' | 'rotalar' | 'baglanti';

export type PowertrainType = 'benzin' | 'elektrik';

export interface VehicleProfile {
  model: string;
  trim: string;
  powertrain: PowertrainType;
  plate: string;
  color: string;
  odometerKm: number;
  frontTireBar: string;
  rearTireBar: string;
  servicePhone: string;
  insuranceNote: string;
  speedLimitAlertKmh: number;
  customHeroImage?: string;
}

export interface ParkedSpot {
  lat: number | null;
  lng: number | null;
  note: string;
  savedAt: string;
  accuracyM?: number | null;
}

export interface FuelLog {
  id: string;
  date: string;
  odometerKm: number;
  amount: number; // liters for benzin, kWh for elektrik
  totalCost: number;
  station: string;
  fullTank: boolean;
}

export type MaintenanceCategory = 'periyodik' | 'lastik' | 'guvenlik' | 'evrak';

export interface MaintenanceItem {
  id: string;
  title: string;
  category: MaintenanceCategory;
  intervalKm?: number;
  lastDoneKm?: number;
  dueDate?: string;
  lastDoneDate?: string;
  notes: string;
  completed: boolean;
}

export interface SavedDestination {
  id: string;
  name: string;
  address: string;
  category: 'ev' | 'is' | 'servis' | 'favori';
}

export interface QuickContact {
  id: string;
  name: string;
  role: string;
  phone: string;
}

export interface MokkaBackupPayload {
  version: number;
  exportedAt: string;
  profile: VehicleProfile;
  parkedSpot: ParkedSpot | null;
  fuelLogs: FuelLog[];
  maintenance: MaintenanceItem[];
  destinations: SavedDestination[];
  contacts: QuickContact[];
}
