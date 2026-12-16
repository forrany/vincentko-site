import { finishGithub } from '../../../../../lib/admin/auth';
import { adminRoute, methodNotAllowed } from '../../../../../lib/admin/guard';

export const prerender = false;
export const GET = adminRoute('GET', ({ request }, config, now) => finishGithub(request, config, now));
export const ALL = () => methodNotAllowed('GET');
