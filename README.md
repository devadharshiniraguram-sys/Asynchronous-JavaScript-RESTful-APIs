# SkyPulse — Live Weather Dashboard

A modern, responsive **Live Weather Dashboard** built with semantic **HTML5**, **CSS3** (glassmorphism, dynamic weather themes, CSS Grid & Flexbox), **vanilla JavaScript** (`async/await` + Fetch API), and a zero-dependency **Node.js** backend proxy.

## Key Features

- **Real-Time Weather Search**: Search any city worldwide using the Search button, pressing `Enter`, clicking quick-city chips, or using your browser's current location.
- **Current Weather Overview**: Displays live temperature in `°C`, feels-like temperature, weather condition label & description, custom animated SVG weather icons, and today's Min / Max range.
- **Live Local Date & Time**: Automatically calculates and ticks the searched city's exact local date and time.
- **Detailed Atmospheric Metrics**: Humidity percentage with comfort indicator, wind speed in `km/h` with wind classification, daily min/max temperature range, atmospheric pressure (`hPa`), and visibility (`km`).
- **5-Day Weather Forecast**: Upcoming 5-day forecast cards with weather icons, conditions, precipitation probability, and proportional temperature range bars.
- **Dynamic Weather UI**: Glassmorphism cards paired with adaptive sky gradients and subtle weather animations (sun/moon, rain, snow, starry night).
- **Robust Error Handling & Validation**: Input validation, loading animation, timeout protection, and friendly error alerts for invalid city names or network issues.

## Project Structure

```text
├── index.html       # Semantic HTML5 dashboard structure
├── styles.css       # Glassmorphism UI, weather themes & responsive breakpoints
├── app.js           # Vanilla JS Fetch integration, DOM rendering & validation
├── server.js        # Zero-dependency Node.js server & secure API proxy
├── .env.example     # Environment variable template (OPENWEATHER_API_KEY, PORT)
├── .gitignore       # Excludes .env and system files
├── package.json     # Project metadata and start script
└── README.md        # Setup and usage documentation
```

## Getting Started

### 1. Run Immediately (Zero-Key Live Mode)

Requires **Node.js 18+**. No external npm packages need to be installed.

```bash
npm start
```

Open **http://localhost:3000** in your browser. Without an API key configured, the server automatically fetches live weather data from the **Open-Meteo** API.

### 2. Optional: Connect OpenWeatherMap API Key Securely

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add your OpenWeatherMap API key inside `.env`:
   ```env
   OPENWEATHER_API_KEY=your_openweathermap_api_key_here
   PORT=3000
   ```
3. Restart `npm start`. Your API key stays securely on the backend (`server.js`) and is never exposed in client-side JavaScript.
