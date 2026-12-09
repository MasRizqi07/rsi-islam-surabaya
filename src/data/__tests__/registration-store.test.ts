import { describe, it, expect, beforeEach } from 'vitest';
import { useRegistrationStore, validatePatientBirthDate } from '@/stores/registration-store';

describe('Registration Store & Birth Date Validation (B6)', () => {
  beforeEach(() => {
    useRegistrationStore.getState().reset();
  });

  it('menerima tanggal lahir valid dan menolak tanggal masa depan, umur > 120, atau kalender tidak valid', () => {
    expect(validatePatientBirthDate('1988-05-15')).toBeNull();
    expect(validatePatientBirthDate('')).toContain('wajib diisi');
    expect(validatePatientBirthDate('2025-02-31')).toContain('tidak valid');
    expect(validatePatientBirthDate('2099-01-01')).toContain('masa depan');
    expect(validatePatientBirthDate('1850-01-01')).toContain('120 tahun');
  });

  it('fillDemoData mengisi data simulasi dengan patientBirthDate dan menerbitkan tiket valid', () => {
    const store = useRegistrationStore.getState();
    store.setPenjamin('bpjs');
    store.setSpecialtyId('penyakit-dalam');
    store.setDoctor('dr-fauzi-rachman-sppd', 'penyakit-dalam');
    store.setAppointment('2026-12-15', '08:00 - 11:00 WIB');
    store.fillDemoData();

    const populated = useRegistrationStore.getState();
    expect(populated.patientBirthDate).toBe('1988-05-15');
    expect(populated.submitRegistration()).toBe(true);

    const submitted = useRegistrationStore.getState();
    expect(submitted.step).toBe(5);
    expect(submitted.queueTicket?.patientBirthDate).toBe('1988-05-15');
  });

  it('submitRegistration menolak submit bila patientBirthDate di masa depan atau umur > 120 tahun', () => {
    const store = useRegistrationStore.getState();
    store.setPenjamin('umum');
    store.setSpecialtyId('penyakit-dalam');
    store.setDoctor('dr-fauzi-rachman-sppd', 'penyakit-dalam');
    store.setAppointment('2026-12-15', '08:00 - 11:00 WIB');
    store.setPatientData({
      patientName: 'Budi Santoso (Simulasi)',
      patientPhone: '081234567890',
      patientBirthDate: '2099-06-01',
    });

    expect(useRegistrationStore.getState().submitRegistration()).toBe(false);

    store.setPatientData({ patientBirthDate: '1850-01-01' });
    expect(useRegistrationStore.getState().submitRegistration()).toBe(false);
  });
});
