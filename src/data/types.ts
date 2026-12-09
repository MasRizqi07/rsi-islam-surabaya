export type Penjamin = 'bpjs' | 'umum' | 'asuransi';
export type PoliCategory = 'reguler' | 'eksekutif';
export type Hari = 'senin' | 'selasa' | 'rabu' | 'kamis' | 'jumat' | 'sabtu' | 'minggu';
export type BuildingId = 'tower' | 'graha';
export type BedStatusLevel = 'tersedia' | 'terbatas' | 'penuh';

export const CLINIC_GROUPS = {
  DASAR: 'dasar',
  SPESIALISTIK: 'spesialistik',
  PENUNJANG: 'penunjang',
} as const;

export interface DoctorSchedule {
  hari: Hari;
  mulai: string;   // Format 24 jam "HH:mm" misal "08:00"
  selesai: string; // Format 24 jam "HH:mm" misal "12:00"
  poli: PoliCategory;
}

export interface Doctor {
  slug: string;
  name: string;
  title: string;           // Gelar klinis lengkap misal "dr. Ahmad Fauzi, Sp.PD"
  specialtyId: string;     // Relasi foreign key ke Specialty.id
  subSpecialty?: string;
  penjamin: Penjamin[];
  poli: PoliCategory[];
  schedule: DoctorSchedule[];
  bio: string;
  isFictional: true;       // Wajib true untuk seluruh data fixture (PRD §9)
  isIllustrative?: true;   // Wajib true di database (P1.2)
}

export interface Specialty {
  id: string;              // Kunci slug unik misal "penyakit-dalam", "jantung"
  name: string;
  group: 'dasar' | 'spesialistik' | 'penunjang';
  summary: string;
  iconName: string;
}

export interface Service {
  slug: string;
  name: string;
  summary: string;
  description: string;
  buildingId: BuildingId;
  floor: number;
  open24h: boolean;
  highlight: boolean;      // Masuk 8 layanan medis terpadu terverifikasi
  verified?: boolean;      // Provenance DB (P1.2)
  sourceNote: string;      // Asal verifikasi sumber publik (misal "S1 Pelayanan & Penunjang")
}

export interface Building {
  id: BuildingId;
  name: string;
  totalFloors: number;
}

export interface FloorInfo {
  buildingId: BuildingId;
  floor: number;
  label: string;
  serviceSlugs: string[];
  known: boolean;          // false jika informasi lantai tidak tersedia di publik (K4)
  verified?: boolean;      // Provenance DB: true mewajibkan sourceNote (P1.2)
  sourceNote?: string;     // Catatan sumber verifikasi publik
  description?: string;
}

export interface HistoryMilestone {
  year: string;
  title: string;
  description: string;
  tag?: string;
}

export interface BedStatusItem {
  unit: 'ICU' | 'ICCU' | 'HCU' | 'NICU' | 'PICU' | 'Rawat Inap Reguler';
  status: BedStatusLevel;
  note?: string;           // Keterangan simulasi tanpa angka klaim presisi (PRD §9)
}
