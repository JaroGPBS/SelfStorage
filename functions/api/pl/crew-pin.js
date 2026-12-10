import {changeCrewPin} from '../../../lib/pl-crew-registration.js';
export const onRequestPost=({request,env})=>changeCrewPin(request,env);
