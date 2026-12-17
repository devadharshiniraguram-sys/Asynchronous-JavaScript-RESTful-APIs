'use strict';

(() => {
  const DEFAULT_CITY = 'London';
  const STORAGE_KEY = 'skypulse_last_city';
  const FETCH_TIMEOUT_MS = 12000;

  const elements = {
    body: document.body,
    searchForm: document.getElementById('search-form'),
    cityInput: document.getElementById('city-input'),
    clearBtn: document.getElementById('clear-btn'),
    searchBtn: document.getElementById('search-btn'),
    locateBtn: document.getElementById('locate-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    quickChips: document.getElementById('quick-chips'),
    errorBanner: document.getElementById('error-banner'),
    errorMessage: document.getElementById('error-message'),
    dismissErrorBtn: document.getElementById('dismiss-error'),
    loadingState: document.getElementById('loading-state'),
    loadingText: document.getElementById('loading-text'),
    weatherContent: document.getElementById('weather-content'),
    weatherParticles: document.getElementById('weather-particles'),

    cityName: document.getElementById('city-name'),
    countryBadge: document.getElementById('country-badge'),
    locationSub: document.getElementById('location-sub'),
    providerBadge: document.getElementById('provider-badge'),
    localTime: document.getElementById('local-time'),
    localDate: document.getElementById('local-date'),
    currentTemp: document.getElementById('current-temp'),
    conditionLabel: document.getElementById('condition-label'),
    conditionDesc: document.getElementById('condition-desc'),
    feelsLike: document.getElementById('feels-like'),
    heroMinTemp: document.getElementById('hero-min-temp'),
    heroMaxTemp: document.getElementById('hero-max-temp'),
    heroWeatherIcon: document.getElementById('hero-weather-icon'),

    humidityValue: document.getElementById('humidity-value'),
    humidityBar: document.getElementById('humidity-bar'),
    humidityStatus: document.getElementById('humidity-status'),
    windValue: document.getElementById('wind-value'),
    windStatus: document.getElementById('wind-status'),
    minTempValue: document.getElementById('min-temp-value'),
    maxTempValue: document.getElementById('max-temp-value'),
    pressureValue: document.getElementById('pressure-value'),
    visibilityValue: document.getElementById('visibility-value'),
    forecastGrid: document.getElementById('forecast-grid')
  };

  let activeLocationMeta = null;
  let lastQuery = { city: DEFAULT_CITY };
  let clockTimerId = null;
  let currentRequestController = null;

  /**
   * Validates city input entered by the user.
   * @param {string} raw
   * @returns {{ valid: boolean, city?: string, error?: string }}
   */
  function validateCityInput(raw) {
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) {
      return { valid: false, error: 'Please enter a city name before searching.' };
    }
    if (trimmed.length < 2) {
      return { valid: false, error: 'City name must be at least 2 characters long.' };
    }
    if (trimmed.length > 100) {
      return { valid: false, error: 'City name is too long. Please shorten your search.' };
    }
    if (/^\d+$/.test(trimmed)) {
      return { valid: false, error: 'Please enter a valid city name rather than only numbers.' };
    }
    if (!/^[\p{L}\p{M}\s.,'-]+$/u.test(trimmed)) {
      return { valid: false, error: 'City name contains unsupported characters.' };
    }
    return { valid: true, city: trimmed };
  }

  /**
   * Toggles loading state UI and disables interactive controls safely.
   * @param {boolean} isLoading
   * @param {string} [message]
   */
  function setLoading(isLoading, message = 'Fetching live weather data...') {
    elements.loadingText.textContent = message;
    elements.loadingState.hidden = !isLoading;
    elements.weatherContent.classList.toggle('is-loading', isLoading);
    elements.searchBtn.disabled = isLoading;
    elements.locateBtn.disabled = isLoading;
    elements.refreshBtn.classList.toggle('spinning', isLoading);
  }

  /**
   * Displays a friendly error banner.
   * @param {string} message
   */
  function showError(message) {
    elements.errorMessage.textContent = message;
    elements.errorBanner.hidden = false;
  }

  /**
   * Hides the error banner.
   */
  function hideError() {
    elements.errorBanner.hidden = true;
    elements.errorMessage.textContent = '';
  }

  /**
   * Fetches JSON with an AbortController timeout.
   * @param {string} url
   * @param {AbortSignal} externalSignal
   */
  async function fetchWithTimeout(url, externalSignal) {
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort('timeout'), FETCH_TIMEOUT_MS);

    const onExternalAbort = () => timeoutController.abort('superseded');
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(url, {
        signal: timeoutController.signal,
        headers: { Accept: 'application/json' }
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
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  /**
   * Maps WMO weather code directly when running without the Node.js backend
   * (e.g., opened via file:// or static server).
   * @param {number} code
   */
  function mapWmoCodeClient(code) {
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
      61: { code: 'rain', label: 'Light Rain', description: 'slight rain' },
      63: { code: 'rain', label: 'Rainy', description: 'moderate rain' },
      65: { code: 'rain', label: 'Heavy Rain', description: 'heavy rain' },
      71: { code: 'snow', label: 'Light Snow', description: 'slight snow fall' },
      73: { code: 'snow', label: 'Snowy', description: 'moderate snow fall' },
      75: { code: 'snow', label: 'Heavy Snow', description: 'heavy snow fall' },
      80: { code: 'rain', label: 'Rain Showers', description: 'slight rain showers' },
      81: { code: 'rain', label: 'Rain Showers', description: 'moderate rain showers' },
      82: { code: 'rain', label: 'Heavy Showers', description: 'violent rain showers' },
      85: { code: 'snow', label: 'Snow Showers', description: 'slight snow showers' },
      86: { code: 'snow', label: 'Snow Showers', description: 'heavy snow showers' },
      95: { code: 'thunderstorm', label: 'Thunderstorm', description: 'thunderstorm' },
      96: { code: 'thunderstorm', label: 'Thunderstorm', description: 'thunderstorm with slight hail' },
      99: { code: 'thunderstorm', label: 'Severe Storm', description: 'thunderstorm with heavy hail' }
    };
    return table[code] || { code: 'cloudy', label: 'Cloudy', description: 'variable clouds' };
  }

  /**
   * Direct browser fallback to Open-Meteo if backend /api/weather is unavailable
   * (for example, when opening index.html directly via file://).
   * @param {{ city?: string, lat?: number, lon?: number }} query
   * @param {AbortSignal} signal
   */
  async function fetchDirectOpenMeteo(query, signal) {
    let lat = query.lat;
    let lon = query.lon;
    let name = 'Current Location';
    let country = '';
    let admin1 = '';

    if (query.city) {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.city)}&count=1&language=en&format=json`;
      const geoRes = await fetchWithTimeout(geoUrl, signal);
      if (!geoRes.ok) {
        throw new Error('Unable to reach the weather geocoding service. Please check your internet connection.');
      }
      const match = Array.isArray(geoRes.data?.results) ? geoRes.data.results[0] : null;
      if (match) {
        lat = Number(match.latitude);
        lon = Number(match.longitude);
        name = match.name || query.city;
        country = match.country_code || match.country || '';
        admin1 = match.admin1 || '';
      } else {
        const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query.city)}&format=jsonv2&addressdetails=1&limit=1`;
        const nomRes = await fetchWithTimeout(nomUrl, signal);
        const nomMatch = nomRes.ok && Array.isArray(nomRes.data) ? nomRes.data[0] : null;
        if (!nomMatch) {
          throw new Error(`City "${query.city}" was not found. Please check the spelling and try another city.`);
        }
        lat = Number(nomMatch.lat);
        lon = Number(nomMatch.lon);
        const addr = nomMatch.address || {};
        name = nomMatch.name || addr.state || addr.city || query.city;
        country = (addr.country_code || '').toUpperCase();
        admin1 = addr.state && addr.state !== name ? addr.state : (addr.country || '');
      }
    }

    const params = new URLSearchParams({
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

    const weatherRes = await fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, signal);
    if (!weatherRes.ok || !weatherRes.data?.current || !weatherRes.data?.daily) {
      throw new Error('Unable to load live weather data right now. Please try again.');
    }

    const data = weatherRes.data;
    const isDay = Number(data.current.is_day) === 1;
    const cond = mapWmoCodeClient(Number(data.current.weather_code));
    if (cond.code === 'clear' && !isDay) {
      cond.label = 'Clear Night';
    }

    const totalDays = Array.isArray(data.daily.time) ? data.daily.time.length : 0;
    const startIdx = totalDays > 5 ? 1 : 0;
    const forecast = [];
    for (let i = startIdx; i < totalDays && forecast.length < 5; i += 1) {
      const fCond = mapWmoCodeClient(Number(data.daily.weather_code?.[i] ?? 0));
      forecast.push({
        dateISO: data.daily.time[i],
        conditionCode: fCond.code,
        conditionLabel: fCond.label,
        tempMinC: Number(Number(data.daily.temperature_2m_min?.[i] ?? 0).toFixed(1)),
        tempMaxC: Number(Number(data.daily.temperature_2m_max?.[i] ?? 0).toFixed(1)),
        precipitationChance: Math.round(Number(data.daily.precipitation_probability_max?.[i] ?? 0))
      });
    }

    const firstVis = Array.isArray(data.hourly?.visibility) ? Number(data.hourly.visibility[0]) : NaN;

    return {
      source: 'open-meteo',
      location: {
        name,
        country,
        admin1,
        lat,
        lon,
        timezoneOffsetSeconds: Number(data.utc_offset_seconds || 0),
        timezoneName: data.timezone || null
      },
      current: {
        temperatureC: Number(Number(data.current.temperature_2m).toFixed(1)),
        feelsLikeC: Number(Number(data.current.apparent_temperature ?? data.current.temperature_2m).toFixed(1)),
        humidity: Math.round(Number(data.current.relative_humidity_2m ?? 0)),
        windSpeedKmh: Number(Number(data.current.wind_speed_10m ?? 0).toFixed(1)),
        conditionCode: cond.code,
        conditionLabel: cond.label,
        conditionDescription: cond.description,
        isDay,
        tempMinC: Number(Number(data.daily.temperature_2m_min?.[0] ?? data.current.temperature_2m).toFixed(1)),
        tempMaxC: Number(Number(data.daily.temperature_2m_max?.[0] ?? data.current.temperature_2m).toFixed(1)),
        pressureHpa: Math.round(Number(data.current.surface_pressure ?? 1013)),
        visibilityKm: Number.isFinite(firstVis) ? Number((firstVis / 1000).toFixed(1)) : null,
        timestampUnix: Math.floor(Date.now() / 1000)
      },
      forecast
    };
  }

  /**
   * Requests live weather via the secure backend proxy, falling back to direct
   * public CORS API only when opened without a backend server.
   * @param {{ city?: string, lat?: number, lon?: number }} query
   */
  async function fetchWeather(query) {
    if (currentRequestController) {
      currentRequestController.abort('superseded');
    }
    const controller = new AbortController();
    currentRequestController = controller;

    hideError();
    setLoading(true, query.city ? `Loading weather for ${query.city}...` : 'Loading weather for your location...');

    try {
      let payload;
      const isFileProtocol = window.location.protocol === 'file:';

      if (!isFileProtocol) {
        const params = new URLSearchParams();
        if (query.city) {
          params.set('city', query.city);
        } else {
          params.set('lat', String(query.lat));
          params.set('lon', String(query.lon));
        }

        try {
          const backendRes = await fetchWithTimeout(`/api/weather?${params.toString()}`, controller.signal);
          if (backendRes.ok && backendRes.data && backendRes.data.current) {
            payload = backendRes.data;
          } else if (backendRes.data && backendRes.data.error) {
            throw new Error(backendRes.data.error);
          } else if (backendRes.status === 404 && !backendRes.data) {
            // Static file server without backend route: use direct Open-Meteo API
            payload = await fetchDirectOpenMeteo(query, controller.signal);
          } else {
            throw new Error('Unable to retrieve weather data right now. Please try again.');
          }
        } catch (innerErr) {
          if (innerErr && innerErr.name === 'TypeError') {
            // Network or missing local backend fallback
            payload = await fetchDirectOpenMeteo(query, controller.signal);
          } else {
            throw innerErr;
          }
        }
      } else {
        payload = await fetchDirectOpenMeteo(query, controller.signal);
      }

      lastQuery = query;
      renderWeatherDashboard(payload);
      if (payload.location?.name && query.city) {
        saveLastCity(payload.location.name);
      }
      updateActiveChip(payload.location?.name || query.city || '');
    } catch (error) {
      if (controller.signal.aborted && controller.signal.reason === 'superseded') {
        return;
      }
      if (error && error.name === 'AbortError') {
        showError('The request timed out. Please check your internet connection and try again.');
      } else {
        showError(error?.message || 'Network error while fetching weather data. Please try again.');
      }
    } finally {
      if (currentRequestController === controller) {
        setLoading(false);
        currentRequestController = null;
      }
    }
  }

  /**
   * Renders the full weather dashboard from normalized API data.
   * @param {any} data
   */
  function renderWeatherDashboard(data) {
    const { location, current, forecast, source } = data;

    // Location details
    elements.cityName.textContent = location.name || 'Unknown City';
    if (location.country) {
      elements.countryBadge.textContent = location.country;
      elements.countryBadge.hidden = false;
    } else {
      elements.countryBadge.hidden = true;
    }

    const subParts = [];
    if (location.admin1 && location.admin1 !== location.name) {
      subParts.push(location.admin1);
    }
    if (Number.isFinite(location.lat) && Number.isFinite(location.lon)) {
      subParts.push(`${location.lat.toFixed(2)}°, ${location.lon.toFixed(2)}°`);
    }
    elements.locationSub.textContent = subParts.join(' • ') || 'Live Weather Station';

    elements.providerBadge.textContent = source === 'openweathermap'
      ? 'Live • OpenWeatherMap'
      : 'Live • Open-Meteo';

    // Start live local clock for the searched city
    activeLocationMeta = location;
    updateLocalClock();
    if (clockTimerId) {
      clearInterval(clockTimerId);
    }
    clockTimerId = setInterval(updateLocalClock, 1000);

    // Current weather stats
    elements.currentTemp.textContent = Math.round(current.temperatureC);
    elements.conditionLabel.textContent = current.conditionLabel;
    elements.conditionDesc.textContent = current.conditionDescription || current.conditionLabel;
    elements.feelsLike.textContent = `${Math.round(current.feelsLikeC)}°C`;
    elements.heroMinTemp.textContent = `${Math.round(current.tempMinC)}°C`;
    elements.heroMaxTemp.textContent = `${Math.round(current.tempMaxC)}°C`;

    // Hero SVG icon
    elements.heroWeatherIcon.innerHTML = createWeatherSvg(current.conditionCode, current.isDay, 'hero');

    // Dynamic background theme & weather particles
    applyWeatherTheme(current.conditionCode, current.isDay);

    // Detailed metrics
    const humidity = Math.max(0, Math.min(100, Math.round(current.humidity)));
    elements.humidityValue.textContent = humidity;
    elements.humidityBar.style.width = `${humidity}%`;
    elements.humidityStatus.textContent = describeHumidity(humidity);

    elements.windValue.textContent = Number(current.windSpeedKmh).toFixed(1);
    elements.windStatus.textContent = describeWind(current.windSpeedKmh);

    elements.minTempValue.textContent = `${Math.round(current.tempMinC)}°C`;
    elements.maxTempValue.textContent = `${Math.round(current.tempMaxC)}°C`;

    elements.pressureValue.textContent = current.pressureHpa ?? '--';
    elements.visibilityValue.textContent = current.visibilityKm !== null && current.visibilityKm !== undefined
      ? `${current.visibilityKm} km`
      : 'N/A';

    // 5-day forecast cards
    renderForecast(forecast);
  }

  /**
   * Updates the displayed local date & ticking time for the selected city.
   */
  function updateLocalClock() {
    if (!activeLocationMeta) return;
    const now = new Date();

    if (activeLocationMeta.timezoneName) {
      try {
        const timeStr = new Intl.DateTimeFormat('en-US', {
          timeZone: activeLocationMeta.timezoneName,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true
        }).format(now);

        const dateStr = new Intl.DateTimeFormat('en-US', {
          timeZone: activeLocationMeta.timezoneName,
          weekday: 'long',
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        }).format(now);

        elements.localTime.textContent = timeStr;
        elements.localDate.textContent = dateStr;
        return;
      } catch {
        // Fallback to UTC offset math if timezoneName is unrecognized
      }
    }

    const offsetMs = Number(activeLocationMeta.timezoneOffsetSeconds || 0) * 1000;
    const shifted = new Date(now.getTime() + offsetMs);

    const timeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(shifted);

    const dateStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }).format(shifted);

    elements.localTime.textContent = timeStr;
    elements.localDate.textContent = dateStr;
  }

  /**
   * Renders the 5-day forecast cards with proportional temperature range bars.
   * @param {Array<any>} forecast
   */
  function renderForecast(forecast) {
    elements.forecastGrid.innerHTML = '';

    if (!Array.isArray(forecast) || forecast.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'metric-caption';
      empty.textContent = '5-day forecast data is currently unavailable for this location.';
      elements.forecastGrid.appendChild(empty);
      return;
    }

    const allMins = forecast.map((d) => d.tempMinC);
    const allMaxs = forecast.map((d) => d.tempMaxC);
    const globalMin = Math.min(...allMins);
    const globalMax = Math.max(...allMaxs);
    const span = Math.max(1, globalMax - globalMin);

    forecast.slice(0, 5).forEach((day, index) => {
      const card = document.createElement('article');
      card.className = 'forecast-card';

      const dateObj = new Date(`${day.dateISO}T12:00:00Z`);
      const dayLabel = index === 0
        ? 'Tomorrow'
        : new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(dateObj);
      const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(dateObj);

      const leftPct = Math.max(0, Math.min(92, ((day.tempMinC - globalMin) / span) * 100));
      const widthPct = Math.max(14, Math.min(100 - leftPct, ((day.tempMaxC - day.tempMinC) / span) * 100));

      const precipHtml = day.precipitationChance > 0
        ? `<span class="forecast-precip">${day.precipitationChance}% precip</span>`
        : '';

      card.innerHTML = `
        <div class="forecast-head">
          <p class="forecast-day">${escapeHtml(dayLabel)}</p>
          <p class="forecast-date">${escapeHtml(dateLabel)}</p>
        </div>
        <div class="forecast-icon" aria-hidden="true">
          ${createWeatherSvg(day.conditionCode, true, `fc-${index}`)}
        </div>
        <p class="forecast-condition">${escapeHtml(day.conditionLabel)}</p>
        ${precipHtml}
        <div class="forecast-temps">
          <span class="forecast-min">${Math.round(day.tempMinC)}°</span>
          <span class="forecast-max">${Math.round(day.tempMaxC)}°</span>
        </div>
        <div class="temp-range-bar" aria-hidden="true">
          <div class="temp-range-fill" style="left: ${leftPct.toFixed(1)}%; width: ${widthPct.toFixed(1)}%;"></div>
        </div>
      `;

      elements.forecastGrid.appendChild(card);
    });
  }

  /**
   * Updates body theme attribute and generates subtle weather-matched particles.
   * @param {string} conditionCode
   * @param {boolean} isDay
   */
  function applyWeatherTheme(conditionCode, isDay) {
    let theme = conditionCode;
    if (conditionCode === 'clear') {
      theme = isDay ? 'clear-day' : 'clear-night';
    } else if (conditionCode === 'drizzle') {
      theme = 'rain';
    }
    elements.body.setAttribute('data-weather', theme);

    const container = elements.weatherParticles;
    container.innerHTML = '';

    if (theme === 'rain' || theme === 'thunderstorm') {
      const count = theme === 'thunderstorm' ? 32 : 24;
      for (let i = 0; i < count; i += 1) {
        const drop = document.createElement('span');
        drop.className = 'particle-rain';
        drop.style.left = `${(i * 4.2 + (i % 3) * 1.7) % 100}%`;
        drop.style.animationDuration = `${0.9 + (i % 5) * 0.2}s`;
        drop.style.animationDelay = `${-(i % 7) * 0.35}s`;
        container.appendChild(drop);
      }
    } else if (theme === 'snow') {
      for (let i = 0; i < 24; i += 1) {
        const flake = document.createElement('span');
        flake.className = 'particle-snow';
        flake.style.left = `${(i * 4.3 + 2) % 100}%`;
        flake.style.animationDuration = `${5 + (i % 5) * 1.1}s`;
        flake.style.animationDelay = `${-(i % 6) * 0.9}s`;
        container.appendChild(flake);
      }
    } else if (theme === 'clear-night') {
      for (let i = 0; i < 28; i += 1) {
        const star = document.createElement('span');
        star.className = 'particle-star';
        star.style.left = `${(i * 13.7) % 98}%`;
        star.style.top = `${(i * 7.9) % 58}%`;
        star.style.animationDuration = `${2 + (i % 4) * 0.9}s`;
        star.style.animationDelay = `${-(i % 5) * 0.6}s`;
        container.appendChild(star);
      }
    }
  }

  /**
   * Generates crisp, custom weather SVG illustrations with unique gradient IDs.
   * @param {string} conditionCode
   * @param {boolean} isDay
   * @param {string} idPrefix
   */
  function createWeatherSvg(conditionCode, isDay, idPrefix) {
    const sunGrad = `${idPrefix}-sun`;
    const cloudGrad = `${idPrefix}-cloud`;
    const moonGrad = `${idPrefix}-moon`;

    const sunDefs = `
      <linearGradient id="${sunGrad}" x1="18" y1="14" x2="54" y2="50" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FEF08A" />
        <stop offset="1" stop-color="#F59E0B" />
      </linearGradient>
    `;
    const cloudDefs = `
      <linearGradient id="${cloudGrad}" x1="18" y1="28" x2="66" y2="62" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FFFFFF" />
        <stop offset="1" stop-color="#CBD5E1" />
      </linearGradient>
    `;
    const moonDefs = `
      <linearGradient id="${moonGrad}" x1="22" y1="14" x2="58" y2="54" gradientUnits="userSpaceOnUse">
        <stop stop-color="#FEF9C3" />
        <stop offset="1" stop-color="#CBD5E1" />
      </linearGradient>
    `;

    const cloudPath = `<path d="M25 58H58C64.627 58 70 52.627 70 46C70 39.779 65.268 34.664 59.197 34.06C57.472 26.526 50.735 20.9 42.685 20.9C33.382 20.9 25.84 28.442 25.84 37.745C25.84 38.206 25.859 38.662 25.895 39.113C21.193 40.273 17.635 44.513 17.635 49.551C17.635 54.217 21.418 58 26.084 58H25Z" fill="url(#${cloudGrad})" />`;

    if (conditionCode === 'clear') {
      if (!isDay) {
        return `
          <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>${moonDefs}</defs>
            <path d="M47 16C34.297 16 24 26.297 24 39C24 51.703 34.297 62 47 62C53.204 62 58.835 59.543 62.971 55.55C52.14 55.025 43.5 46.08 43.5 35.125C43.5 27.646 47.523 21.108 53.524 17.551C51.454 16.557 49.288 16 47 16Z" fill="url(#${moonGrad})" />
            <circle cx="20" cy="22" r="2.2" fill="#FEF08A" />
            <circle cx="62" cy="26" r="1.8" fill="#E0F2FE" />
            <circle cx="57" cy="40" r="1.4" fill="#FEF08A" />
          </svg>
        `;
      }
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${sunDefs}</defs>
          <circle cx="40" cy="40" r="17" fill="url(#${sunGrad})" />
          <path d="M40 9V16M40 64V71M9 40H16M64 40H71M18.1 18.1L23 23M57 57L61.9 61.9M61.9 18.1L57 23M23 57L18.1 61.9" stroke="#FDE047" stroke-width="3.5" stroke-linecap="round" />
        </svg>
      `;
    }

    if (conditionCode === 'partly-cloudy') {
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${sunDefs}${cloudDefs}</defs>
          <circle cx="29" cy="29" r="12" fill="url(#${sunGrad})" />
          <path d="M29 10V14M10 29H14M15.6 15.6L18.5 18.5M42.4 15.6L39.5 18.5" stroke="#FDE047" stroke-width="2.8" stroke-linecap="round" />
          ${cloudPath}
        </svg>
      `;
    }

    if (conditionCode === 'rain' || conditionCode === 'drizzle') {
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${cloudDefs}</defs>
          ${cloudPath}
          <path d="M28 63L25 71M41 63L38 72M54 63L51 71" stroke="#7DD3FC" stroke-width="3.2" stroke-linecap="round" />
        </svg>
      `;
    }

    if (conditionCode === 'thunderstorm') {
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${cloudDefs}</defs>
          ${cloudPath}
          <path d="M43 56L35 67H43L39 76L51 63H43L47 56H43Z" fill="#FDE047" />
        </svg>
      `;
    }

    if (conditionCode === 'snow') {
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${cloudDefs}</defs>
          ${cloudPath}
          <circle cx="28" cy="67" r="2.7" fill="#E0F2FE" />
          <circle cx="42" cy="70" r="2.7" fill="#FFFFFF" />
          <circle cx="55" cy="66" r="2.7" fill="#E0F2FE" />
        </svg>
      `;
    }

    if (conditionCode === 'fog') {
      return `
        <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>${cloudDefs}</defs>
          ${cloudPath}
          <path d="M20 64H60M26 70H54" stroke="#CBD5E1" stroke-width="3.2" stroke-linecap="round" />
        </svg>
      `;
    }

    return `
      <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>${cloudDefs}</defs>
        ${cloudPath}
      </svg>
    `;
  }

  function describeHumidity(humidity) {
    if (humidity < 30) return 'Dry air';
    if (humidity <= 60) return 'Comfortable level';
    if (humidity <= 75) return 'Moderately humid';
    return 'High humidity';
  }

  function describeWind(speedKmh) {
    if (speedKmh < 6) return 'Calm air';
    if (speedKmh < 20) return 'Light breeze';
    if (speedKmh < 38) return 'Moderate wind';
    if (speedKmh < 60) return 'Strong breeze';
    return 'High wind';
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateActiveChip(cityName) {
    const normalized = (cityName || '').trim().toLowerCase();
    const chips = elements.quickChips.querySelectorAll('.city-chip');
    chips.forEach((chip) => {
      const chipCity = (chip.dataset.city || '').toLowerCase();
      chip.classList.toggle('active', chipCity === normalized);
    });
  }

  function saveLastCity(city) {
    try {
      window.localStorage.setItem(STORAGE_KEY, city);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
  }

  function loadLastCity() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) || DEFAULT_CITY;
    } catch {
      return DEFAULT_CITY;
    }
  }

  function syncClearButton() {
    elements.clearBtn.hidden = elements.cityInput.value.length === 0;
  }

  // Event Listeners
  elements.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const validation = validateCityInput(elements.cityInput.value);
    if (!validation.valid) {
      showError(validation.error);
      elements.cityInput.focus();
      return;
    }
    fetchWeather({ city: validation.city });
  });

  elements.cityInput.addEventListener('input', () => {
    syncClearButton();
    if (!elements.errorBanner.hidden) {
      hideError();
    }
  });

  elements.clearBtn.addEventListener('click', () => {
    elements.cityInput.value = '';
    syncClearButton();
    elements.cityInput.focus();
  });

  elements.dismissErrorBtn.addEventListener('click', hideError);

  elements.quickChips.addEventListener('click', (event) => {
    const button = event.target.closest('.city-chip');
    if (!button) return;
    const city = button.dataset.city;
    if (!city) return;
    elements.cityInput.value = city;
    syncClearButton();
    fetchWeather({ city });
  });

  elements.refreshBtn.addEventListener('click', () => {
    fetchWeather(lastQuery);
  });

  elements.locateBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showError('Geolocation is not supported by your browser. Please search by city name instead.');
      return;
    }
    setLoading(true, 'Detecting your current location...');
    hideError();

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        elements.cityInput.value = '';
        syncClearButton();
        fetchWeather({ lat: latitude, lon: longitude });
      },
      (geoError) => {
        setLoading(false);
        if (geoError.code === geoError.PERMISSION_DENIED) {
          showError('Location permission was denied. Please enter a city name in the search bar.');
        } else {
          showError('Could not determine your location. Please search by city name.');
        }
      },
      { timeout: 10000, maximumAge: 300000 }
    );
  });

  // Initial live fetch on dashboard load
  const initialCity = loadLastCity();
  syncClearButton();
  fetchWeather({ city: initialCity });
})();
