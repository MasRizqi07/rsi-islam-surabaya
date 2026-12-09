import {
  getDoctors,
  getSpecialties,
  getServices,
  getTowerFloors,
} from '@/server/repositories';
import type { Doctor, Specialty, Service, FloorInfo } from '@/data/types';

export async function getDoctorsFromDb(): Promise<Doctor[]> {
  return getDoctors();
}

export async function getSpecialtiesFromDb(): Promise<Specialty[]> {
  return getSpecialties();
}

export async function getServicesFromDb(): Promise<Service[]> {
  return getServices();
}

export async function getTowerFloorsFromDb(): Promise<FloorInfo[]> {
  return getTowerFloors();
}
