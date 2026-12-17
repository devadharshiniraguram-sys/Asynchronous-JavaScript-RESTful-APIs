'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const ROOT_DIR = __dirname;
loadEnvFile(path.join(ROOT_DIR, '.env'));

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const OPENWEATHER_API_KEY = (process.env.OPENWEATHER_API_KEY || '').trim();
const REQUEST_TIMEOUT_MS = 10000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const STATIC_ROUTES = new Set(['/', '/index.html', '/styles.css', '/app.js']);

/**
 * Loads key=value pairs from a local .env file without overriding existing
 * environment variables.
 * @param {string} envPath
 */
function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore malformed or unreadable .env files and rely on process.env
  }
}

/**
 * Fetches JSON from an upstream API with an AbortController timeout.
 * @param {string} url
 * @param {Record<string, string>} [headers]
 * @returns {Promise<{ ok: boolean, status: number, data: any }>}
 */
async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...headers
      }
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Maps OpenWeatherMap weather condition IDs to unified dashboard conditions.
 * @param {number} id
 * @returns {{ code: string, label: string }}
 */
function mapOpenWeatherCondition(id) {
  if (id >= 200 && id < 300) return { code: 'thunderstorm', label: 'Thunderstorm' };
  if (id >= 300 && id < 400) return { code: 'drizzle', label: 'Drizzle' };
  if (id >= 500 && id < 600) return { code: 'rain', label: 'Rainy' };
  if (id >= 600 && id < 700) return { code: 'snow', label: 'Snowy' };
  if (id >= 700 && id < 800) return { code: 'fog', label: 'Misty' };
  if (id === 800) return { code: 'clear', label: 'Sunny' };
  if (id === 801 || id === 802) return { code: 'partly-cloudy', label: 'Partly Cloudy' };
  return { code: 'cloudy', label: 'Cloudy' };
}

/**
 * Maps WMO weather codes (Open-Meteo) to unified dashboard conditions.
 * @param {number} wmoCode
 * @returns {{ code: string, label: string, description: string }}
 */
function mapWmoCondition(wmoCode) {
  const table = {
    0: { code: 'clear', label: 'Clear Sky', description: 'clear sky' },
    1: { code: 'partly-cloudy', label: 'Mainly Clear', description: 'mainly clear skies' },
    2: { code: 'partly-cloudy', label: 'Partly Cloudy', description: 'partly cloudy' },
    3: { code: 'cloudy', label: 'Cloudy', description: 'overcast clouds' },
    45: { code: 'fog', label: 'Foggy', description: 'fog' },
    48: { code: 'fog', label: 'Rime Fog', description: 'depositing rime fog' },
    51: { code: 'drizzle', label: 'Light Drizzle', description: 'light drizzle' },
    53: { code: 'drizzle', label: 'Drizzle', description: 'moderate drizzle' },
    55: { code: 'drizzle', label: 'Dense Drizzle', description: 'dense drizzle' },
    56: { code: 'drizzle', label: 'Freezing Drizzle', description: 'light freezing drizzle' },
    57: { code: 'drizzle', label: 'Freezing Drizzle', description: 'dense freezing drizzle' },
    61: { code: 'rain', label: 'Light Rain', description: 'slight rain' },
    63: { code: 'rain', label: 'Rainy', description: 'moderate rain' },
    65: { code: 'rain', label: 'Heavy Rain', description: 'heavy rain' },
    66: { code: 'rain', label: 'Freezing Rain', description: 'light freezing rain' },
    67: { code: 'rain', label: 'Freezing Rain', description: 'heavy freezing rain' },
    71: { code: 'snow', label: 'Light Snow', description: 'slight snow fall' },
    73: { code: 'snow', label: 'Snowy', description: 'moderate snow fall' },
    75: { code: 'snow', label: 'Heavy Snow', description: 'heavy snow fall' },
    77: { code: 'snow', label: 'Snow Grains', description: 'snow grains' },
    80: { code: 'rain', label: 'Rain Showers', description: 'slight rain showers' },
    81: { code: 'rain', label: 'Rain Showers', description: 'moderate rain showers' },
    82: { code: 'rain', label: 'Heavy Showers', description: 'violent rain showers' },
    85: { code: 'snow', label: 'Snow Showers', description: 'slight snow showers' },
    86: { code: 'snow', label: 'Snow Showers', description: 'heavy snow showers' },
    95: { code: 'thunderstorm', label: 'Thunderstorm', description: 'thunderstorm' },
    96: { code: 'thunderstorm', label: 'Thunderstorm', description: 'thunderstorm with slight hail' },
    99: { code: 'thunderstorm', label: 'Severe Storm', description: 'thunderstorm with heavy hail' }
  };
  return table[wmoCode] || { code: 'cloudy', label: 'Cloudy', description: 'variable clouds' };
}

/**
 * Formats a YYYY-MM-DD string from a Unix timestamp shifted by offsetSeconds.
 * @param {number} unixSeconds
 * @param {number} offsetSeconds
 * @returns {string}
 */
function toShiftedDateISO(unixSeconds, offsetSeconds) {
  const shifted = new Date((unixSeconds + offsetSeconds) * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Fetches live weather and 5-day forecast from OpenWeatherMap using the
 * server-side API key.
 * @param {{ city?: string, lat?: number, lon?: number }} query
 */
async function fetchFromOpenWeatherMap(query) {
  const baseParams = new URLSearchParams({
    units: 'metric',
    appid: OPENWEATHER_API_KEY
  });

  if (query.city) {
    baseParams.set('q', query.city);
  } else {
    baseParams.set('lat', String(query.lat));
    baseParams.set('lon', String(query.lon));
  }

  const currentUrl = `https://api.openweathermap.org/data/2.5/weather?${baseParams.toString()}`;
  const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?${baseParams.toString()}`;

  const [currentRes, forecastRes] = await Promise.all([
    fetchJson(currentUrl),
    fetchJson(forecastUrl)
  ]);

  if (!currentRes.ok) {
    if (currentRes.status === 404) {
      throw createHttpError(404, `City "${query.city || 'location'}" was not found. Please check the spelling and try again.`);
    }
    if (currentRes.status === 401) {
      throw createHttpError(502, 'The configured OpenWeatherMap API key is invalid or not yet active.');
    }
    if (currentRes.status === 429) {
      throw createHttpError(429, 'Weather service rate limit reached. Please try again in a moment.');
    }
    throw createHttpError(502, 'Unable to retrieve weather data from OpenWeatherMap right now.');
  }

  const cw = currentRes.data;
  const timezoneOffset = Number(cw.timezone || 0);
  const weatherItem = Array.isArray(cw.weather) && cw.weather[0] ? cw.weather[0] : { id: 800, main: 'Clear', description: 'clear sky', icon: '01d' };
  const mappedCurrent = mapOpenWeatherCondition(Number(weatherItem.id));
  const isDay = typeof weatherItem.icon === 'string'
    ? weatherItem.icon.endsWith('d')
    : (cw.dt >= (cw.sys?.sunrise || 0) && cw.dt <= (cw.sys?.sunset || Number.MAX_SAFE_INTEGER));

  if (mappedCurrent.code === 'clear' && !isDay) {
    mappedCurrent.label = 'Clear Night';
  }

  const todayISO = toShiftedDateISO(Number(cw.dt), timezoneOffset);
  const groupedDays = new Map();

  if (forecastRes.ok && Array.isArray(forecastRes.data?.list)) {
    for (const entry of forecastRes.data.list) {
      const dateISO = toShiftedDateISO(Number(entry.dt), timezoneOffset);
      const localHour = new Date((Number(entry.dt) + timezoneOffset) * 1000).getUTCHours();
      const entryWeather = Array.isArray(entry.weather) && entry.weather[0] ? entry.weather[0] : { id: 800, description: 'clear sky' };
      const tempMin = Number(entry.main?.temp_min ?? entry.main?.temp ?? 0);
      const tempMax = Number(entry.main?.temp_max ?? entry.main?.temp ?? 0);
      const popPercent = Math.round(Number(entry.pop || 0) * 100);

      if (!groupedDays.has(dateISO)) {
        groupedDays.set(dateISO, {
          dateISO,
          minTemp: tempMin,
          maxTemp: tempMax,
          bestHourDiff: Math.abs(localHour - 13),
          conditionId: Number(entryWeather.id),
          description: entryWeather.description || '',
          precipitationChance: popPercent
        });
      } else {
        const day = groupedDays.get(dateISO);
        day.minTemp = Math.min(day.minTemp, tempMin);
        day.maxTemp = Math.max(day.maxTemp, tempMax);
        day.precipitationChance = Math.max(day.precipitationChance, popPercent);
        const hourDiff = Math.abs(localHour - 13);
        if (hourDiff < day.bestHourDiff) {
          day.bestHourDiff = hourDiff;
          day.conditionId = Number(entryWeather.id);
          day.description = entryWeather.description || '';
        }
      }
    }
  }

  const todayGroup = groupedDays.get(todayISO);
  const tempMinC = todayGroup
    ? Math.min(Number(cw.main?.temp_min ?? cw.main?.temp), todayGroup.minTemp)
    : Number(cw.main?.temp_min ?? cw.main?.temp);
  const tempMaxC = todayGroup
    ? Math.max(Number(cw.main?.temp_max ?? cw.main?.temp), todayGroup.maxTemp)
    : Number(cw.main?.temp_max ?? cw.main?.temp);

  const upcomingDays = Array.from(groupedDays.values())
    .filter((d) => d.dateISO > todayISO)
    .slice(0, 5);

  const forecast = upcomingDays.map((day) => {
    const cond = mapOpenWeatherCondition(day.conditionId);
    return {
      dateISO: day.dateISO,
      conditionCode: cond.code,
      conditionLabel: cond.label,
      tempMinC: Number(day.minTemp.toFixed(1)),
      tempMaxC: Number(day.maxTemp.toFixed(1)),
      precipitationChance: day.precipitationChance
    };
  });

  return {
    source: 'openweathermap',
    location: {
      name: cw.name || query.city || 'Selected Location',
      country: cw.sys?.country || '',
      admin1: '',
      lat: Number(cw.coord?.lat ?? 0),
      lon: Number(cw.coord?.lon ?? 0),
      timezoneOffsetSeconds: timezoneOffset,
      timezoneName: null
    },
    current: {
      temperatureC: Number(Number(cw.main?.temp ?? 0).toFixed(1)),
      feelsLikeC: Number(Number(cw.main?.feels_like ?? cw.main?.temp ?? 0).toFixed(1)),
      humidity: Math.round(Number(cw.main?.humidity ?? 0)),
      windSpeedKmh: Number((Number(cw.wind?.speed ?? 0) * 3.6).toFixed(1)),
      conditionCode: mappedCurrent.code,
      conditionLabel: mappedCurrent.label,
      conditionDescription: weatherItem.description || mappedCurrent.label.toLowerCase(),
      isDay,
      tempMinC: Number(tempMinC.toFixed(1)),
      tempMaxC: Number(tempMaxC.toFixed(1)),
      pressureHpa: Math.round(Number(cw.main?.pressure ?? 1013)),
      visibilityKm: typeof cw.visibility === 'number' ? Number((cw.visibility / 1000).toFixed(1)) : null,
      timestampUnix: Number(cw.dt || Math.floor(Date.now() / 1000))
    },
    forecast
  };
}

/**
 * Fetches live weather and 5-day forecast from Open-Meteo (zero-key live fallback).
 * @param {{ city?: string, lat?: number, lon?: number }} query
 */
async function fetchFromOpenMeteo(query) {
  let lat = query.lat;
  let lon = query.lon;
  let locationName = 'Current Location';
  let country = '';
  let admin1 = '';

  if (query.city) {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.city)}&count=1&language=en&format=json`;
    const geoRes = await fetchJson(geoUrl);
    if (!geoRes.ok) {
      throw createHttpError(502, 'Unable to reach the geocoding service right now. Please try again.');
    }
    const match = Array.isArray(geoRes.data?.results) ? geoRes.data.results[0] : null;
    if (match) {
      lat = Number(match.latitude);
      lon = Number(match.longitude);
      locationName = match.name || query.city;
      country = match.country_code || match.country || '';
      admin1 = match.admin1 || '';
    } else {
      // Fallback to Nominatim so states/regions (e.g. "Tamil Nadu") also resolve
      const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query.city)}&format=jsonv2&addressdetails=1&limit=1`;
      const nomRes = await fetchJson(nomUrl, {
        'User-Agent': 'LiveWeatherDashboard/1.0'
      });
      const nomMatch = nomRes.ok && Array.isArray(nomRes.data) ? nomRes.data[0] : null;
      if (!nomMatch) {
        throw createHttpError(404, `City "${query.city}" was not found. Please check the spelling and try another city.`);
      }
      lat = Number(nomMatch.lat);
      lon = Number(nomMatch.lon);
      const addr = nomMatch.address || {};
      locationName = nomMatch.name || addr.state || addr.city || query.city;
      country = (addr.country_code || '').toUpperCase();
      admin1 = addr.state && addr.state !== locationName ? addr.state : (addr.country || '');
    }
  } else {
    // Best-effort reverse geocode for coordinate lookups
    try {
      const revUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
      const revRes = await fetchJson(revUrl, {
        'User-Agent': 'LiveWeatherDashboard/1.0'
      });
      if (revRes.ok && revRes.data?.address) {
        const addr = revRes.data.address;
        locationName = addr.city || addr.town || addr.village || addr.county || revRes.data.name || 'Current Location';
        country = (addr.country_code || '').toUpperCase();
        admin1 = addr.state || '';
      }
    } catch {
      // Coordinate label fallback is acceptable
    }
  }

  const forecastParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,surface_pressure',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    hourly: 'visibility',
    timezone: 'auto',
    forecast_days: '6',
    wind_speed_unit: 'kmh',
    temperature_unit: 'celsius'
  });

  const weatherUrl = `https://api.open-meteo.com/v1/forecast?${forecastParams.toString()}`;
  const weatherRes = await fetchJson(weatherUrl);

  if (!weatherRes.ok || !weatherRes.data?.current || !weatherRes.data?.daily) {
    throw createHttpError(502, 'Unable to fetch live weather data right now. Please try again shortly.');
  }

  const data = weatherRes.data;
  const current = data.current;
  const daily = data.daily;
  const isDay = Number(current.is_day) === 1;
  const mappedCurrent = mapWmoCondition(Number(current.weather_code));
  if (mappedCurrent.code === 'clear' && !isDay) {
    mappedCurrent.label = 'Clear Night';
  }

  // Pick nearest hourly visibility if available
  let visibilityKm = null;
  if (Array.isArray(data.hourly?.visibility) && data.hourly.visibility.length > 0) {
    const firstVis = Number(data.hourly.visibility[0]);
    if (Number.isFinite(firstVis)) {
      visibilityKm = Number((firstVis / 1000).toFixed(1));
    }
  }

  const todayMin = Number(daily.temperature_2m_min?.[0] ?? current.temperature_2m);
  const todayMax = Number(daily.temperature_2m_max?.[0] ?? current.temperature_2m);

  const forecast = [];
  const totalDays = Array.isArray(daily.time) ? daily.time.length : 0;
  const startIndex = totalDays > 5 ? 1 : 0;
  for (let i = startIndex; i < totalDays && forecast.length < 5; i += 1) {
    const cond = mapWmoCondition(Number(daily.weather_code?.[i] ?? 0));
    forecast.push({
      dateISO: daily.time[i],
      conditionCode: cond.code,
      conditionLabel: cond.label,
      tempMinC: Number(Number(daily.temperature_2m_min?.[i] ?? 0).toFixed(1)),
      tempMaxC: Number(Number(daily.temperature_2m_max?.[i] ?? 0).toFixed(1)),
      precipitationChance: Math.round(Number(daily.precipitation_probability_max?.[i] ?? 0))
    });
  }

  return {
    source: 'open-meteo',
    location: {
      name: locationName,
      country,
      admin1,
      lat,
      lon,
      timezoneOffsetSeconds: Number(data.utc_offset_seconds || 0),
      timezoneName: data.timezone || null
    },
    current: {
      temperatureC: Number(Number(current.temperature_2m).toFixed(1)),
      feelsLikeC: Number(Number(current.apparent_temperature ?? current.temperature_2m).toFixed(1)),
      humidity: Math.round(Number(current.relative_humidity_2m ?? 0)),
      windSpeedKmh: Number(Number(current.wind_speed_10m ?? 0).toFixed(1)),
      conditionCode: mappedCurrent.code,
      conditionLabel: mappedCurrent.label,
      conditionDescription: mappedCurrent.description,
      isDay,
      tempMinC: Number(todayMin.toFixed(1)),
      tempMaxC: Number(todayMax.toFixed(1)),
      pressureHpa: Math.round(Number(current.surface_pressure ?? 1013)),
      visibilityKm,
      timestampUnix: Math.floor(Date.now() / 1000)
    },
    forecast
  };
}

/**
 * Helper to create an error with an HTTP status code.
 * @param {number} statusCode
 * @param {string} message
 */
function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Sends a JSON response with appropriate security and cache headers.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

/**
 * Serves static frontend assets safely from ROOT_DIR.
 * @param {string} pathname
 * @param {http.ServerResponse} res
 */
function serveStaticFile(pathname, res) {
  if (!STATIC_ROUTES.has(pathname)) {
    sendJson(res, 404, { error: 'Resource not found.' });
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  const fullPath = path.join(ROOT_DIR, relativePath);
  const ext = path.extname(fullPath);

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      sendJson(res, 404, { error: 'File not found.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  if (!req.url || req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname, searchParams } = parsedUrl;

  if (pathname === '/api/health') {
    sendJson(res, 200, {
      status: 'ok',
      provider: OPENWEATHER_API_KEY ? 'openweathermap' : 'open-meteo',
      openWeatherConfigured: Boolean(OPENWEATHER_API_KEY)
    });
    return;
  }

  if (pathname === '/api/weather') {
    const rawCity = (searchParams.get('city') || '').trim();
    const rawLat = searchParams.get('lat');
    const rawLon = searchParams.get('lon');

    let query;
    if (rawCity) {
      if (rawCity.length > 100) {
        sendJson(res, 400, { error: 'City name is too long. Please enter a shorter city name.' });
        return;
      }
      query = { city: rawCity };
    } else if (rawLat !== null && rawLon !== null) {
      const lat = Number(rawLat);
      const lon = Number(rawLon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        sendJson(res, 400, { error: 'Invalid geographic coordinates provided.' });
        return;
      }
      query = { lat, lon };
    } else {
      sendJson(res, 400, { error: 'Please enter a city name to search.' });
      return;
    }

    try {
      const weatherPayload = OPENWEATHER_API_KEY
        ? await fetchFromOpenWeatherMap(query)
        : await fetchFromOpenMeteo(query);
      sendJson(res, 200, weatherPayload);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        sendJson(res, 504, { error: 'The weather service took too long to respond. Please try again.' });
        return;
      }
      const status = error?.statusCode || 502;
      const message = error?.message || 'Unable to load weather data. Please check your connection and try again.';
      sendJson(res, status, { error: message });
    }
    return;
  }

  serveStaticFile(pathname, res);
});

server.listen(PORT, () => {
  const providerLabel = OPENWEATHER_API_KEY ? 'OpenWeatherMap (API key loaded)' : 'Open-Meteo (live no-key fallback)';
  console.log(`Live Weather Dashboard running at http://localhost:${PORT} [Provider: ${providerLabel}]`);
});
