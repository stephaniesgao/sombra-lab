import type { Place } from './data';
export type UserLocation = { latitude: number; longitude: number; accuracy: number; method?: 'map' };
export type LocationError = 'unsupported' | 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'blocked';
// Read-only capability checks; never change browser or device permissions.
export function locationEnvironmentError(context:{secure:boolean;available:boolean;allowed?:boolean}):LocationError|undefined {
 if(!context.secure)return 'insecure';
 if(context.allowed===false)return 'blocked';
 if(!context.available)return 'unsupported';
 return undefined;
}
export function distanceMeters(a: Pick<UserLocation,'latitude'|'longitude'>, b: Pick<Place,'latitude'|'longitude'>) {
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const lat = rad(b.latitude-a.latitude), lon = rad(b.longitude-a.longitude);
  const h = Math.sin(lat/2)**2 + Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(lon/2)**2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));
}
// Search all shelters, independent of the current search or layer controls.
export function nearestShelter(places: Place[], location: UserLocation) {
  let nearest: { place: Place; distance: number } | undefined;
  for (const place of places) {
    if (place.layer !== 'shelter') continue;
    const distance = distanceMeters(location,place);
    if (!nearest || distance < nearest.distance) nearest = { place, distance };
  }
  return nearest;
}
export function walkingDirections(location: UserLocation, place: Place) {
  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({api:'1',origin:`${location.latitude},${location.longitude}`,destination:`${place.latitude},${place.longitude}`,travelmode:'walking'}).toString();
  return url.href;
}
export function requestLocation(geolocation: Pick<Geolocation,'getCurrentPosition'> | undefined): Promise<UserLocation> {
  if (!geolocation) return Promise.reject('unsupported' satisfies LocationError);
  const attempt = (options: PositionOptions): Promise<UserLocation> => new Promise((resolve,reject)=> {
    // Native timeouts may exclude time spent waiting for permission or a provider.
    const watchdog = setTimeout(()=>reject('timeout'), (options.timeout ?? 10000) + 5000);
    const fail = (error: LocationError) => {clearTimeout(watchdog);reject(error);};
    try {
      geolocation.getCurrentPosition(position=> {
        clearTimeout(watchdog);
        const { latitude, longitude, accuracy } = position.coords;
        if (![latitude,longitude,accuracy].every(Number.isFinite) || Math.abs(latitude)>90 || Math.abs(longitude)>180 || accuracy<0) {reject('unavailable');return;}
        resolve({latitude,longitude,accuracy});
      }, error=>fail(({1:'denied',2:'unavailable',3:'timeout'} as Record<number,LocationError>)[error.code] || 'unavailable'), options);
    } catch {fail('unavailable');}
  });
  // A network/cached fix often succeeds on laptops where precise GPS times out.
  return attempt({enableHighAccuracy:false,timeout:10000,maximumAge:60000}).catch(error=> {
    if(error === 'denied') return Promise.reject(error);
    return attempt({enableHighAccuracy:true,timeout:15000,maximumAge:0});
  });
}
export const locationText = {
  es: { insecure:'La ubicación necesita HTTPS o localhost. Abre la dirección local del prototipo.', blocked:'El navegador integrado bloquea el acceso a la ubicación en esta página. Abre el sitio en un navegador externo.', help:'Ayuda con la ubicación', explanation:'La ubicación proviene del navegador y del dispositivo, no de la clave de Google Maps. Un tiempo de espera agotado significa que no se recibió una posición; no identifica por sí solo la causa.', helpBrowser:'Abre esta misma dirección en Safari o Chrome y permite la ubicación para este sitio cuando pulses Cerca de mí.', helpDevice:'Comprueba que los servicios de ubicación del dispositivo y el permiso del navegador estén activados.', helpFallback:'Si sigue sin responder, usa Elegir punto de partida. No se tratará como una ubicación detectada.', pick:'Elegir punto de partida', picking:'Haz clic en el mapa para elegir dónde estás.', cancel:'Cancelar', manual:'Punto de partida elegido en el mapa', nearest:'Encontrar refugio más cercano', locating:'Buscando tu ubicación…', clear:'Borrar mi ubicación', privacy:'Ubicación de un solo uso. Calcular la ruta comparte el inicio y destino con Google.', route:'Calcular ruta a pie aquí', distance:'Distancia aproximada en línea recta', accuracy:'Precisión de ubicación', closest:'Refugio más cercano en línea recta', caveat:'La ruta a pie puede ser más larga. Horarios y acceso sin verificar.', unsupported:'Este navegador no admite ubicación. Puedes seguir buscando en la lista.',denied:'Permiso de ubicación denegado. Habilítalo en el navegador y vuelve a intentar.',unavailable:'No se pudo obtener tu ubicación. Comprueba la ubicación del dispositivo y vuelve a intentar.',timeout:'El navegador no respondió a tiempo. Prueba en Safari o Chrome, o elige tu punto en el mapa.', empty:'No hay refugios válidos para comparar.' },
  en: { insecure:'Location needs HTTPS or localhost. Open the local prototype address.', blocked:'The embedded browser blocks location access on this page. Open the site in an external browser.', help:'Location help', explanation:'Location comes from your browser and device, not the Google Maps key. A timeout means no position was received; it does not identify the underlying cause.', helpBrowser:'Open this same address in Safari or Chrome and allow location for this site when you click Near me.', helpDevice:'Check that device location services and the browser’s location permission are enabled.', helpFallback:'If it still cannot locate you, use Choose starting point. It will be labelled as a manual location.', pick:'Choose starting point', picking:'Click the map to choose where you are.', cancel:'Cancel', manual:'Starting point selected on the map', nearest:'Find nearest shelter', locating:'Finding your location…', clear:'Clear my location', privacy:'One-time location. Calculating a route shares the start and destination with Google.', route:'Calculate walking route here', distance:'Approximate straight-line distance', accuracy:'Location accuracy', closest:'Nearest shelter by straight-line distance', caveat:'The walking route may be longer. Hours and access are unverified.', unsupported:'This browser does not support location. You can still search the list.',denied:'Location permission was denied. Enable it in your browser and try again.',unavailable:'Could not determine your location. Check device location settings and try again.',timeout:'The browser timed out. Try Safari or Chrome, or choose your starting point on the map.',empty:'No valid shelters are available to compare.' }
};
