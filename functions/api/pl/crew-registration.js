import {publicRegistration} from '../../../lib/pl-crew-registration.js';
export const onRequestPost=({request,env})=>publicRegistration(request,env);
