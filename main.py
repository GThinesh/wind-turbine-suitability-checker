from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import httpx
from typing import Optional
import statistics
import math
import asyncio
from datetime import datetime, timedelta
from collections import defaultdict

app = FastAPI(title="Wind Turbine Suitability App")

# Small wind turbine parameters
CUT_IN_SPEED = 3.0  # m/s - minimum speed for power generation
RATED_SPEED = 12.0  # m/s - speed at which turbine reaches rated power
CUT_OUT_SPEED = 25.0  # m/s - safety cutoff


class LocationRequest(BaseModel):
    latitude: float
    longitude: float


class MonthlyData(BaseModel):
    month: str
    avg_speed: float
    score: int
    generation_hours: float  # estimated hours of generation per day
    hourly_speeds: list[float]  # 24 values, one per hour


class LocationData(BaseModel):
    elevation: float  # meters above sea level
    air_density: float  # kg/m³
    avg_temperature: float  # °C (annual average)


class SuitabilityResult(BaseModel):
    score: int
    rating: str
    average_wind_speed: float
    wind_consistency: float
    measurement_height: int
    recommendation: str
    details: dict
    monthly_data: list[MonthlyData]
    hourly_averages: list[float]  # 24 values for hour-of-day averages
    years_analyzed: int
    location_data: LocationData  # For power calculations


def get_wind_direction_name(degrees: float) -> str:
    """Convert wind direction degrees to compass direction."""
    directions = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
                  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    index = round(degrees / 22.5) % 16
    return directions[index]


def calculate_air_density(elevation: float, temperature: float) -> float:
    """
    Calculate air density based on elevation and temperature.
    Uses the barometric formula and ideal gas law.

    ρ = (P * M) / (R * T)
    where P = P0 * exp(-Mgh/RT)

    Simplified: ρ = ρ0 * exp(-elevation / 8500) * (288.15 / (temperature + 273.15))
    """
    # Sea level standard air density
    rho_0 = 1.225  # kg/m³

    # Scale height for atmosphere (approximate)
    scale_height = 8500  # meters

    # Standard temperature at sea level
    T0 = 288.15  # K (15°C)

    # Temperature in Kelvin
    T = temperature + 273.15

    # Calculate air density
    pressure_factor = math.exp(-elevation / scale_height)
    temperature_factor = T0 / T

    return round(rho_0 * pressure_factor * temperature_factor, 4)


def calculate_generation_potential(speed: float) -> float:
    """
    Calculate power generation potential (0-1) based on wind speed.
    Returns fraction of rated power.
    """
    if speed < CUT_IN_SPEED:
        return 0.0
    elif speed >= CUT_OUT_SPEED:
        return 0.0  # Safety cutoff
    elif speed >= RATED_SPEED:
        return 1.0  # Full rated power
    else:
        # Power increases with cube of wind speed (simplified)
        # Normalized between cut-in and rated speed
        return ((speed - CUT_IN_SPEED) / (RATED_SPEED - CUT_IN_SPEED)) ** 2


def calculate_monthly_score(avg_speed: float, consistency: float) -> int:
    """Calculate score for a single month."""
    if avg_speed >= 6:
        speed_score = 60
    elif avg_speed >= 5:
        speed_score = 50
    elif avg_speed >= 4:
        speed_score = 40
    elif avg_speed >= 3:
        speed_score = 25
    elif avg_speed >= 2:
        speed_score = 10
    else:
        speed_score = 0

    consistency_score = (consistency / 100) * 40
    return int(speed_score + consistency_score)


def process_historical_data(timestamps: list[str], wind_speeds: list[float], wind_directions: list[float]):
    """
    Process historical wind data to extract monthly and hourly patterns.
    """
    # Organize data by month and hour
    monthly_hourly_speeds = defaultdict(lambda: defaultdict(list))  # month -> hour -> [speeds]
    monthly_speeds = defaultdict(list)  # month -> [speeds]
    hourly_speeds = defaultdict(list)  # hour -> [speeds]
    all_directions = []

    for ts, speed, direction in zip(timestamps, wind_speeds, wind_directions):
        if speed is None or direction is None:
            continue

        dt = datetime.fromisoformat(ts)
        month = dt.month
        hour = dt.hour

        monthly_hourly_speeds[month][hour].append(speed)
        monthly_speeds[month].append(speed)
        hourly_speeds[hour].append(speed)
        all_directions.append(direction)

    # Calculate monthly data
    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                   "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    monthly_data = []
    for month in range(1, 13):
        speeds = monthly_speeds.get(month, [])
        if not speeds:
            monthly_data.append(MonthlyData(
                month=month_names[month-1],
                avg_speed=0,
                score=0,
                generation_hours=0,
                hourly_speeds=[0] * 24
            ))
            continue

        avg_speed = statistics.mean(speeds)
        std_dev = statistics.stdev(speeds) if len(speeds) > 1 else 0
        consistency = max(0, 100 - (std_dev / max(avg_speed, 0.1)) * 50)

        # Calculate hourly averages for this month
        hourly_avg = []
        generation_hours = 0
        for hour in range(24):
            hour_speeds = monthly_hourly_speeds[month].get(hour, [])
            if hour_speeds:
                hour_avg = statistics.mean(hour_speeds)
                hourly_avg.append(round(hour_avg, 2))
                # Count as generation hour if average is above cut-in
                if hour_avg >= CUT_IN_SPEED:
                    generation_hours += 1
            else:
                hourly_avg.append(0)

        monthly_data.append(MonthlyData(
            month=month_names[month-1],
            avg_speed=round(avg_speed, 2),
            score=calculate_monthly_score(avg_speed, consistency),
            generation_hours=round(generation_hours, 1),
            hourly_speeds=hourly_avg
        ))

    # Calculate overall hourly averages (across all months)
    hourly_averages = []
    for hour in range(24):
        speeds = hourly_speeds.get(hour, [])
        if speeds:
            hourly_averages.append(round(statistics.mean(speeds), 2))
        else:
            hourly_averages.append(0)

    # Calculate overall statistics
    all_speeds = [s for speeds in monthly_speeds.values() for s in speeds]

    return {
        "monthly_data": monthly_data,
        "hourly_averages": hourly_averages,
        "all_speeds": all_speeds,
        "all_directions": all_directions
    }


def calculate_suitability(processed_data: dict, years_analyzed: int, location_data: LocationData) -> SuitabilityResult:
    """Calculate overall wind turbine suitability from processed historical data."""

    all_speeds = processed_data["all_speeds"]
    all_directions = processed_data["all_directions"]
    monthly_data = processed_data["monthly_data"]
    hourly_averages = processed_data["hourly_averages"]

    if not all_speeds:
        raise ValueError("No valid wind data")

    avg_speed = statistics.mean(all_speeds)
    max_speed = max(all_speeds)
    min_speed = min(all_speeds)
    std_dev = statistics.stdev(all_speeds) if len(all_speeds) > 1 else 0

    consistency = max(0, 100 - (std_dev / max(avg_speed, 0.1)) * 50)

    avg_direction = statistics.mean(all_directions) if all_directions else 0
    dominant_dir = get_wind_direction_name(avg_direction)

    # Calculate overall score
    if avg_speed >= 6:
        speed_score = 60
    elif avg_speed >= 5:
        speed_score = 50
    elif avg_speed >= 4:
        speed_score = 40
    elif avg_speed >= 3:
        speed_score = 25
    elif avg_speed >= 2:
        speed_score = 10
    else:
        speed_score = 0

    consistency_score = (consistency / 100) * 40
    total_score = int(speed_score + consistency_score)

    # Calculate average generation hours per day
    avg_generation_hours = statistics.mean([m.generation_hours for m in monthly_data if m.generation_hours > 0]) if monthly_data else 0

    # Determine rating and recommendation
    if total_score >= 80:
        rating = "Excellent"
        recommendation = f"This location is ideal for a small wind turbine. Based on {years_analyzed} years of data, you can expect an average of {avg_generation_hours:.1f} hours of power generation per day."
    elif total_score >= 60:
        rating = "Good"
        recommendation = f"This location is suitable for a small wind turbine. Based on {years_analyzed} years of data, expect around {avg_generation_hours:.1f} hours of generation per day."
    elif total_score >= 40:
        rating = "Moderate"
        recommendation = f"A wind turbine may work here with about {avg_generation_hours:.1f} hours of daily generation. Consider a hybrid solar-wind system."
    elif total_score >= 20:
        rating = "Poor"
        recommendation = f"Wind conditions are marginal with only {avg_generation_hours:.1f} hours of potential generation per day. Solar panels may be a better option."
    else:
        rating = "Not Suitable"
        recommendation = "Wind speeds are too low for effective power generation. Consider solar or other alternatives."

    return SuitabilityResult(
        score=total_score,
        rating=rating,
        average_wind_speed=round(avg_speed, 2),
        wind_consistency=round(consistency, 1),
        measurement_height=10,
        recommendation=recommendation,
        details={
            "max_wind_speed": round(max_speed, 2),
            "min_wind_speed": round(min_speed, 2),
            "speed_variability": round(std_dev, 2),
            "dominant_direction": dominant_dir,
            "data_points": len(all_speeds),
            "speed_score": speed_score,
            "consistency_score": round(consistency_score, 1),
            "avg_generation_hours": round(avg_generation_hours, 1),
            "cut_in_speed": CUT_IN_SPEED,
            "rated_speed": RATED_SPEED
        },
        monthly_data=monthly_data,
        hourly_averages=hourly_averages,
        years_analyzed=years_analyzed,
        location_data=location_data
    )


@app.post("/api/analyze", response_model=SuitabilityResult)
async def analyze_location(location: LocationRequest):
    """
    Analyze wind conditions using 5 years of historical data.
    Uses Open-Meteo Historical API.
    """
    # Calculate date range (5 years of historical data)
    end_date = datetime.now() - timedelta(days=7)  # End a week ago for data availability
    start_date = end_date - timedelta(days=5*365)  # 5 years back

    async with httpx.AsyncClient() as client:
        # Fetch wind data and elevation in parallel
        wind_url = "https://archive-api.open-meteo.com/v1/archive"
        wind_params = {
            "latitude": location.latitude,
            "longitude": location.longitude,
            "start_date": start_date.strftime("%Y-%m-%d"),
            "end_date": end_date.strftime("%Y-%m-%d"),
            "hourly": "wind_speed_10m,wind_direction_10m,temperature_2m",
            "timezone": "auto"
        }

        # Fetch elevation data
        elevation_url = "https://api.open-meteo.com/v1/elevation"
        elevation_params = {
            "latitude": location.latitude,
            "longitude": location.longitude
        }

        try:
            wind_response, elevation_response = await asyncio.gather(
                client.get(wind_url, params=wind_params, timeout=60.0),
                client.get(elevation_url, params=elevation_params, timeout=10.0)
            )
            wind_response.raise_for_status()
            elevation_response.raise_for_status()
            wind_data = wind_response.json()
            elevation_data = elevation_response.json()
        except httpx.TimeoutException:
            raise HTTPException(status_code=504, detail="Request timed out. Please try again.")
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"Failed to fetch data: {str(e)}")

    # Extract elevation
    elevation = elevation_data.get("elevation", [0])[0] if elevation_data.get("elevation") else 0

    hourly = wind_data.get("hourly", {})
    timestamps = hourly.get("time", [])
    wind_speeds = hourly.get("wind_speed_10m", [])
    wind_directions = hourly.get("wind_direction_10m", [])
    temperatures = hourly.get("temperature_2m", [])

    if not wind_speeds or not timestamps:
        raise HTTPException(status_code=404, detail="No wind data available for this location")

    # Calculate average temperature
    valid_temps = [t for t in temperatures if t is not None]
    avg_temperature = statistics.mean(valid_temps) if valid_temps else 15.0

    # Calculate air density
    air_density = calculate_air_density(elevation, avg_temperature)

    location_data = LocationData(
        elevation=round(elevation, 1),
        air_density=air_density,
        avg_temperature=round(avg_temperature, 1)
    )

    # Process the historical data
    processed_data = process_historical_data(timestamps, wind_speeds, wind_directions)

    if not processed_data["all_speeds"]:
        raise HTTPException(status_code=404, detail="No valid wind data available")

    # Calculate years actually analyzed
    years_analyzed = min(5, len(set(datetime.fromisoformat(ts).year for ts in timestamps if ts)))

    result = calculate_suitability(processed_data, years_analyzed, location_data)
    return result


# Mount static files
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/")
async def root():
    return FileResponse("static/index.html")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
