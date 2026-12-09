import 'server-only';

export { getDoctors, getDoctorBySlug, getDoctorSlugs } from './doctors';
export { getSpecialties, getSpecialtyById, getQuickSpecialties } from './specialties';
export { getServices, getServiceBySlug, getServiceSlugs } from './services';
export { getBuildings, getFloors, getTowerFloors, getGrahaFloors } from './buildings';
export { getHistoryMilestones } from './history';
export { getBedStatuses } from './bed-status';
