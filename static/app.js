// Initialize the map centered on a default location
const map = L.map('map').setView([51.505, -0.09], 4);

// Add OpenStreetMap tile layer
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

// Marker for selected location
let marker = null;

// Chart instances
let monthlyChart = null;
let hourlyChart = null;
let powerChart = null;

// Store wind data for reactive updates
let windData = null;

// DOM elements
const coordsDisplay = document.getElementById('coords');
const loadingEl = document.getElementById('loading');
const resultsEl = document.getElementById('results');
const placeholderEl = document.getElementById('placeholder');
const errorEl = document.getElementById('error');

// Result elements
const scoreCircle = document.getElementById('score-circle');
const scoreValue = document.getElementById('score-value');
const ratingEl = document.getElementById('rating');
const yearsBadge = document.getElementById('years-badge');
const avgSpeedEl = document.getElementById('avg-speed');
const consistencyEl = document.getElementById('consistency');
const genHoursEl = document.getElementById('gen-hours');
const directionEl = document.getElementById('direction');
const recommendationText = document.getElementById('recommendation-text');
const detailsList = document.getElementById('details-list');
const errorMessage = document.getElementById('error-message');
const heatmapEl = document.getElementById('heatmap');
const powerHeatmapEl = document.getElementById('power-heatmap');

// Power calculator elements
const airDensityValue = document.getElementById('air-density-value');
const elevationValue = document.getElementById('elevation-value');
const temperatureValue = document.getElementById('temperature-value');
const rotorDiameterInput = document.getElementById('rotor-diameter');
const rotorDiameterValue = document.getElementById('rotor-diameter-value');
const sweptAreaValue = document.getElementById('swept-area-value');
const powerCoefficientInput = document.getElementById('power-coefficient');
const powerCoefficientValue = document.getElementById('power-coefficient-value');
const efficiencyInput = document.getElementById('efficiency');
const efficiencyValue = document.getElementById('efficiency-value');
const cutInSpeedInput = document.getElementById('cut-in-speed');
const cutInSpeedValue = document.getElementById('cut-in-speed-value');
const ratedSpeedInput = document.getElementById('rated-speed');
const ratedSpeedValue = document.getElementById('rated-speed-value');
const ratedPowerInput = document.getElementById('rated-power');
const ratedPowerValue = document.getElementById('rated-power-value');
const annualEnergyEl = document.getElementById('annual-energy');
const avgPowerEl = document.getElementById('avg-power');
const capacityFactorEl = document.getElementById('capacity-factor');

// Show/hide sections
function showSection(section) {
    loadingEl.classList.add('hidden');
    resultsEl.classList.add('hidden');
    placeholderEl.classList.add('hidden');
    errorEl.classList.add('hidden');

    if (section === 'loading') loadingEl.classList.remove('hidden');
    else if (section === 'results') resultsEl.classList.remove('hidden');
    else if (section === 'placeholder') placeholderEl.classList.remove('hidden');
    else if (section === 'error') errorEl.classList.remove('hidden');
}

// Get rating class based on rating text
function getRatingClass(rating) {
    const ratingLower = rating.toLowerCase().replace(' ', '-');
    return `rating-${ratingLower}`;
}

// Animate score circle
function animateScore(score) {
    const degrees = (score / 100) * 360;
    scoreCircle.style.background = `conic-gradient(#4facfe ${degrees}deg, #252d48 ${degrees}deg)`;

    let currentScore = 0;
    const increment = score / 30;
    const interval = setInterval(() => {
        currentScore += increment;
        if (currentScore >= score) {
            currentScore = score;
            clearInterval(interval);
        }
        scoreValue.textContent = Math.round(currentScore);
    }, 30);
}

// Get turbine parameters from UI
function getTurbineParams() {
    const diameter = parseFloat(rotorDiameterInput.value);
    const area = Math.PI * Math.pow(diameter / 2, 2);
    const cp = parseFloat(powerCoefficientInput.value);
    const efficiency = parseFloat(efficiencyInput.value);
    const cutIn = parseFloat(cutInSpeedInput.value);
    const rated = parseFloat(ratedSpeedInput.value);
    const ratedPower = parseFloat(ratedPowerInput.value);
    const airDensity = windData ? windData.location_data.air_density : 1.225;

    return { diameter, area, cp, efficiency, cutIn, rated, ratedPower, airDensity };
}

// Calculate power output for a given wind speed
function calculatePower(windSpeed, params) {
    const { area, cp, efficiency, cutIn, rated, ratedPower, airDensity } = params;

    if (windSpeed < cutIn) {
        return 0; // Below cut-in speed
    }

    if (windSpeed >= 25) {
        return 0; // Above cut-out speed (safety)
    }

    // Calculate theoretical power: P = 0.5 * rho * A * v^3 * Cp * eta
    const theoreticalPower = 0.5 * airDensity * area * Math.pow(windSpeed, 3) * cp * efficiency;

    // Cap at rated power
    if (windSpeed >= rated) {
        return ratedPower;
    }

    // Return the minimum of theoretical and rated
    return Math.min(theoreticalPower, ratedPower);
}

// Update power calculator displays
function updatePowerCalculatorUI() {
    const params = getTurbineParams();

    // Update display values
    rotorDiameterValue.textContent = params.diameter.toFixed(1);
    sweptAreaValue.textContent = params.area.toFixed(2);
    powerCoefficientValue.textContent = params.cp.toFixed(2);
    efficiencyValue.textContent = params.efficiency.toFixed(2);
    cutInSpeedValue.textContent = params.cutIn.toFixed(1);
    ratedSpeedValue.textContent = params.rated.toFixed(1);
    ratedPowerValue.textContent = params.ratedPower;

    // Recalculate power outputs if we have wind data
    if (windData) {
        updatePowerOutputs();
    }
}

// Calculate and update all power outputs
function updatePowerOutputs() {
    if (!windData) return;

    const params = getTurbineParams();
    const monthlyData = windData.monthly_data;

    // Calculate monthly power output for each hour
    let totalAnnualEnergy = 0;
    let totalHours = 0;
    const monthlyPowerData = [];

    monthlyData.forEach(month => {
        const hourlyPowers = month.hourly_speeds.map(speed => calculatePower(speed, params));
        const avgMonthlyPower = hourlyPowers.reduce((a, b) => a + b, 0) / 24;

        // Approximate hours per month
        const daysInMonth = 30.44; // Average
        const monthlyEnergy = avgMonthlyPower * 24 * daysInMonth; // Wh
        totalAnnualEnergy += monthlyEnergy;
        totalHours += 24 * daysInMonth;

        monthlyPowerData.push({
            month: month.month,
            hourlyPowers: hourlyPowers,
            avgPower: avgMonthlyPower
        });
    });

    const avgPower = totalAnnualEnergy / totalHours;
    const capacityFactor = (avgPower / params.ratedPower) * 100;

    // Update summary displays
    if (totalAnnualEnergy >= 1000000) {
        annualEnergyEl.textContent = (totalAnnualEnergy / 1000000).toFixed(2) + ' MWh';
    } else if (totalAnnualEnergy >= 1000) {
        annualEnergyEl.textContent = (totalAnnualEnergy / 1000).toFixed(1) + ' kWh';
    } else {
        annualEnergyEl.textContent = totalAnnualEnergy.toFixed(0) + ' Wh';
    }

    avgPowerEl.textContent = avgPower >= 1000 ? (avgPower / 1000).toFixed(2) + ' kW' : avgPower.toFixed(0) + ' W';
    capacityFactorEl.textContent = capacityFactor.toFixed(1) + '%';

    // Update power chart
    updatePowerChart(monthlyPowerData);

    // Update power heatmap
    updatePowerHeatmap(monthlyPowerData, params);

    // Update wind speed heatmap with current cut-in speed
    createHeatmap(windData.monthly_data, params.cutIn);
}

// Create/update power output chart
function updatePowerChart(monthlyPowerData) {
    const ctx = document.getElementById('power-chart').getContext('2d');

    if (powerChart) {
        powerChart.destroy();
    }

    const months = monthlyPowerData.map(m => m.month);
    const avgPowers = monthlyPowerData.map(m => m.avgPower);

    powerChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: months,
            datasets: [{
                label: 'Avg Power Output (W)',
                data: avgPowers,
                backgroundColor: avgPowers.map(p => p > 0 ? 'rgba(100, 255, 218, 0.8)' : 'rgba(239, 83, 80, 0.6)'),
                borderColor: 'rgba(100, 255, 218, 1)',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            scales: {
                x: {
                    ticks: { color: '#8892b0' },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' }
                },
                y: {
                    ticks: { color: '#8892b0' },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' },
                    title: {
                        display: true,
                        text: 'Power (W)',
                        color: '#8892b0'
                    }
                }
            },
            plugins: {
                legend: {
                    labels: { color: '#ccd6f6' }
                }
            }
        }
    });
}

// Create power heatmap
function updatePowerHeatmap(monthlyPowerData, params) {
    const months = monthlyPowerData.map(m => m.month);

    let html = '';

    // Header row with months
    html += '<div class="heatmap-label"></div>';
    months.forEach(month => {
        html += `<div class="heatmap-header">${month}</div>`;
    });

    // Find max power for color scaling
    let maxPower = 0;
    monthlyPowerData.forEach(month => {
        month.hourlyPowers.forEach(p => {
            if (p > maxPower) maxPower = p;
        });
    });

    // Data rows (hours)
    for (let hour = 0; hour < 24; hour++) {
        html += `<div class="heatmap-label">${hour}:00</div>`;
        monthlyPowerData.forEach(month => {
            const power = month.hourlyPowers[hour] || 0;
            const color = getPowerColor(power, maxPower);
            const powerDisplay = power >= 1000 ? (power / 1000).toFixed(1) + 'kW' : power.toFixed(0) + 'W';
            html += `<div class="heatmap-cell" style="background: ${color};" title="${month.month} ${hour}:00 - ${powerDisplay}"></div>`;
        });
    }

    powerHeatmapEl.innerHTML = html;
}

// Get color for power output
function getPowerColor(power, maxPower) {
    if (power === 0) {
        return 'rgb(50, 50, 70)'; // Dark gray for no power
    }

    const ratio = Math.min(power / Math.max(maxPower, 1), 1);
    // Green gradient from light to dark
    const r = Math.round(50 - ratio * 50);
    const g = Math.round(100 + ratio * 155);
    const b = Math.round(80 - ratio * 30);
    return `rgb(${r}, ${g}, ${b})`;
}

// Get color for wind speed (for heatmap)
function getSpeedColor(speed, cutIn = 3.0) {
    if (speed < cutIn) {
        // Red to orange gradient for below cut-in
        const ratio = speed / cutIn;
        const r = 239;
        const g = Math.round(68 + ratio * 100);
        const b = 68;
        return `rgb(${r}, ${g}, ${b})`;
    } else {
        // Green gradient for above cut-in
        const maxSpeed = 15;
        const ratio = Math.min((speed - cutIn) / (maxSpeed - cutIn), 1);
        const r = Math.round(100 - ratio * 100);
        const g = Math.round(200 + ratio * 55);
        const b = Math.round(100 - ratio * 50);
        return `rgb(${r}, ${g}, ${b})`;
    }
}

// Create monthly chart
function createMonthlyChart(monthlyData) {
    const ctx = document.getElementById('monthly-chart').getContext('2d');

    if (monthlyChart) {
        monthlyChart.destroy();
    }

    const months = monthlyData.map(m => m.month);
    const speeds = monthlyData.map(m => m.avg_speed);
    const genHours = monthlyData.map(m => m.generation_hours);

    monthlyChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: months,
            datasets: [
                {
                    label: 'Avg Wind Speed (m/s)',
                    data: speeds,
                    backgroundColor: 'rgba(79, 172, 254, 0.8)',
                    borderColor: 'rgba(79, 172, 254, 1)',
                    borderWidth: 1,
                    yAxisID: 'y'
                },
                {
                    label: 'Generation Hours/Day',
                    data: genHours,
                    type: 'line',
                    borderColor: '#64ffda',
                    backgroundColor: 'rgba(100, 255, 218, 0.2)',
                    fill: true,
                    tension: 0.4,
                    yAxisID: 'y1'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            interaction: {
                mode: 'index',
                intersect: false
            },
            scales: {
                x: {
                    ticks: { color: '#8892b0' },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' }
                },
                y: {
                    type: 'linear',
                    position: 'left',
                    title: {
                        display: true,
                        text: 'Wind Speed (m/s)',
                        color: '#4facfe'
                    },
                    ticks: { color: '#8892b0' },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' }
                },
                y1: {
                    type: 'linear',
                    position: 'right',
                    title: {
                        display: true,
                        text: 'Gen Hours/Day',
                        color: '#64ffda'
                    },
                    ticks: { color: '#8892b0' },
                    grid: { display: false },
                    min: 0,
                    max: 24
                }
            },
            plugins: {
                legend: {
                    labels: { color: '#ccd6f6' }
                }
            }
        }
    });
}

// Create hourly chart
function createHourlyChart(hourlyAverages, cutInSpeed = 3.0) {
    const ctx = document.getElementById('hourly-chart').getContext('2d');

    if (hourlyChart) {
        hourlyChart.destroy();
    }

    const hours = Array.from({ length: 24 }, (_, i) => `${i}:00`);

    // Create gradient colors based on whether speed is above cut-in
    const backgroundColors = hourlyAverages.map(speed =>
        speed >= cutInSpeed ? 'rgba(100, 255, 218, 0.8)' : 'rgba(239, 83, 80, 0.6)'
    );

    hourlyChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: hours,
            datasets: [{
                label: 'Avg Wind Speed (m/s)',
                data: hourlyAverages,
                backgroundColor: backgroundColors,
                borderColor: backgroundColors.map(c => c.replace('0.8', '1').replace('0.6', '1')),
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            scales: {
                x: {
                    ticks: {
                        color: '#8892b0',
                        maxRotation: 45,
                        minRotation: 45
                    },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' }
                },
                y: {
                    ticks: { color: '#8892b0' },
                    grid: { color: 'rgba(136, 146, 176, 0.1)' },
                    title: {
                        display: true,
                        text: 'Wind Speed (m/s)',
                        color: '#8892b0'
                    }
                }
            },
            plugins: {
                legend: {
                    display: false
                }
            }
        }
    });
}

// Create heatmap
function createHeatmap(monthlyData, cutInSpeed = 3.0) {
    const months = monthlyData.map(m => m.month);

    let html = '';

    // Header row with months
    html += '<div class="heatmap-label"></div>';
    months.forEach(month => {
        html += `<div class="heatmap-header">${month}</div>`;
    });

    // Data rows (hours)
    for (let hour = 0; hour < 24; hour++) {
        html += `<div class="heatmap-label">${hour}:00</div>`;
        monthlyData.forEach(month => {
            const speed = month.hourly_speeds[hour] || 0;
            const color = getSpeedColor(speed, cutInSpeed);
            const generating = speed >= cutInSpeed;
            html += `<div class="heatmap-cell" style="background: ${color};" title="${month.month} ${hour}:00 - ${speed.toFixed(1)} m/s${generating ? ' (generating)' : ''}"></div>`;
        });
    }

    heatmapEl.innerHTML = html;
}

// Display results
function displayResults(data) {
    showSection('results');
    windData = data; // Store for reactive updates

    // Animate score
    animateScore(data.score);

    // Set rating with appropriate class
    ratingEl.textContent = data.rating;
    ratingEl.className = getRatingClass(data.rating);

    // Set years badge
    yearsBadge.textContent = `Based on ${data.years_analyzed} years of data`;

    // Set stats
    avgSpeedEl.textContent = data.average_wind_speed;
    consistencyEl.textContent = data.wind_consistency;
    genHoursEl.textContent = data.details.avg_generation_hours;
    directionEl.textContent = data.details.dominant_direction;

    // Set recommendation
    recommendationText.textContent = data.recommendation;

    // Set location data for power calculator
    if (data.location_data) {
        airDensityValue.textContent = data.location_data.air_density;
        elevationValue.textContent = data.location_data.elevation;
        temperatureValue.textContent = data.location_data.avg_temperature;
    }

    // Create charts
    createMonthlyChart(data.monthly_data);
    const cutIn = parseFloat(cutInSpeedInput.value);
    createHourlyChart(data.hourly_averages, cutIn);
    createHeatmap(data.monthly_data, cutIn);

    // Calculate and display power outputs
    updatePowerCalculatorUI();

    // Set details
    detailsList.innerHTML = `
        <li><span>Measurement Height</span><span>${data.measurement_height}m</span></li>
        <li><span>Max Wind Speed</span><span>${data.details.max_wind_speed} m/s</span></li>
        <li><span>Min Wind Speed</span><span>${data.details.min_wind_speed} m/s</span></li>
        <li><span>Speed Variability</span><span>${data.details.speed_variability} m/s</span></li>
        <li><span>Data Points</span><span>${data.details.data_points.toLocaleString()} hours</span></li>
        <li><span>Speed Score</span><span>${data.details.speed_score}/60</span></li>
        <li><span>Consistency Score</span><span>${data.details.consistency_score}/40</span></li>
    `;
}

// Display error
function displayError(message) {
    showSection('error');
    errorMessage.textContent = message;
}

// Analyze location
async function analyzeLocation(lat, lng) {
    showSection('loading');

    try {
        const response = await fetch('/api/analyze', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                latitude: lat,
                longitude: lng
            })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.detail || 'Failed to analyze location');
        }

        const data = await response.json();
        displayResults(data);

        // Update marker popup
        if (marker) {
            marker.setPopupContent(`<b>${data.rating}</b><br>Score: ${data.score}/100<br>Avg: ${data.average_wind_speed} m/s`);
        }

    } catch (error) {
        displayError(error.message);
    }
}

// Handle map click
map.on('click', function(e) {
    const { lat, lng } = e.latlng;

    // Update coordinates display
    coordsDisplay.textContent = `Latitude: ${lat.toFixed(6)}, Longitude: ${lng.toFixed(6)}`;

    // Update or create marker
    if (marker) {
        marker.setLatLng(e.latlng);
    } else {
        marker = L.marker(e.latlng).addTo(map);
    }

    // Add popup to marker
    marker.bindPopup(`<b>Analyzing...</b><br>Lat: ${lat.toFixed(4)}<br>Lng: ${lng.toFixed(4)}`).openPopup();

    // Analyze the location
    analyzeLocation(lat, lng);
});

// Set up event listeners for power calculator inputs
function setupPowerCalculatorListeners() {
    const inputs = [
        rotorDiameterInput,
        powerCoefficientInput,
        efficiencyInput,
        cutInSpeedInput,
        ratedSpeedInput,
        ratedPowerInput
    ];

    inputs.forEach(input => {
        input.addEventListener('input', updatePowerCalculatorUI);
    });
}

// Initialize
setupPowerCalculatorListeners();
updatePowerCalculatorUI(); // Initial display update

// Try to get user's location on load
if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
        (position) => {
            const { latitude, longitude } = position.coords;
            map.setView([latitude, longitude], 8);
        },
        () => {
            // Default to showing Europe if geolocation fails
            map.setView([48, 10], 4);
        }
    );
}
