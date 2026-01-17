# Wind Turbine Suitability Analyzer

A web application that analyzes wind conditions for small wind turbine installation based on 5 years of historical data.

## Features

- **Interactive Map**: Click anywhere to analyze wind conditions
- **5 Years of Historical Data**: Uses Open-Meteo Archive API
- **Monthly & Hourly Analysis**: Detailed wind patterns by time
- **Power Calculator**: Adjust turbine parameters to estimate power output
- **Reactive Graphs**: All calculations update instantly without API calls
- **Location-Aware**: Calculates air density based on elevation and temperature

## Tech Stack

- **Backend**: Python FastAPI
- **Frontend**: HTML, CSS, JavaScript
- **Charts**: Chart.js
- **Maps**: Leaflet.js
- **Wind Data**: Open-Meteo API (free, no API key needed)

## Local Development

```bash
# Install dependencies
pip install -r requirements.txt

# Run the server
uvicorn main:app --reload

# Open http://localhost:8000
```

## Deployment

This app is configured for easy deployment on Render.com:

1. Push to GitHub
2. Connect to Render
3. Deploy automatically

## License

MIT
