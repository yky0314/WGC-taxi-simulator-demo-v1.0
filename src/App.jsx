import React, { useState, useEffect, useCallback } from "react";
import Map from "react-map-gl/mapbox";
import { DeckGL } from "@deck.gl/react";
import { ScatterplotLayer, PathLayer } from "@deck.gl/layers";
import "mapbox-gl/dist/mapbox-gl.css";

// Import the simulation service (Ensure src/services/simulationService.js exists)
import { fetchSimulationData } from "./services/simulationService";

// Mapbox Token
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

// Passenger Position (Mission St & 19th St, SF)
const PASSENGER_POSITION = [-122.4, 37.79];

// SF Bounds (for random point generation)
const SF_BOUNDS = {
  minLng: -122.43,
  maxLng: -122.39,
  minLat: 37.77,
  maxLat: 37.81,
};

// Initial Map View
const INITIAL_VIEW_STATE = {
  longitude: -122.4025,
  latitude: 37.79,
  zoom: 14,
  pitch: 30,
  bearing: 0,
};

// Simulation Configuration
const SIMULATION_SPEED_FACTOR = 0.02;
const SIMULATION_INTERVAL_MS = 30;

function App() {
  const [viewState, setViewState] = useState(INITIAL_VIEW_STATE);
  const [mapGlContext, setMapGlContext] = useState(null);

  // --- State Definitions ---
  const [blueDriver, setBlueDriver] = useState(null); // Target Driver (WGC)
  const [redDrivers, setRedDrivers] = useState([]); // Competitors

  const [blueRoute, setBlueRoute] = useState([]); // Target Route
  const [redRoutes, setRedRoutes] = useState([]); // Competitor Routes

  const [blueTrajectory, setBlueTrajectory] = useState([]); // Target Trajectory
  const [redTrajectories, setRedTrajectories] = useState([]); // Competitor Trajectories

  const [isSimulating, setIsSimulating] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Arrival Times
  const [arrivalTimes, setArrivalTimes] = useState({ blue: 0, red: [] });
  // Arrival Status
  const [arrivedDrivers, setArrivedDrivers] = useState({
    blue: false,
    red: [],
  });

  // Route Progress (for interpolation)
  const [routeProgress, setRouteProgress] = useState({ blue: 0, red: [] });

  // Speed variations
  const [driverSpeeds] = useState({
    blue: 1.0,
    red: [0.7, 0.9, 1.1],
  });

  /**
   * ✨ Core Process: Start Simulation
   * Resets state, fetches backend data, initializes drivers
   */
  const startSimulationProcess = async (startPoint) => {
    if (isSimulating || isLoading) return;

    setIsLoading(true);

    // Reset State
    setBlueTrajectory([]);
    setRedTrajectories([]);
    setArrivalTimes({ blue: 0, red: [] });
    setArrivedDrivers({ blue: false, red: [] });
    setRouteProgress({ blue: 0, red: [] });

    try {
      console.log("Requesting WGC path data...");

      // Call Service Layer
      const data = await fetchSimulationData(startPoint, PASSENGER_POSITION);

      if (!data || !data.bluePath || !data.redPaths) {
        throw new Error("Backend returned invalid data format");
      }

      // 1. Initialize Target Driver (WGC)
      const validBlueStart = data.blueSnappedStart || startPoint;
      setBlueRoute(data.bluePath);
      setBlueDriver({
        name: "Target Driver (WGC)",
        position: validBlueStart,
      });
      setBlueTrajectory([validBlueStart]);

      // 2. Initialize Competitors
      const initialRedDrivers = data.redPaths.map((path, i) => ({
        name: `Competitor ${i + 1}`,
        position: path[0],
      }));
      setRedRoutes(data.redPaths);
      setRedDrivers(initialRedDrivers);
      setRedTrajectories(data.redPaths.map((path) => [path[0]]));

      // Initialize Competitor States
      const redCount = data.redPaths.length;
      setArrivalTimes({ blue: 0, red: Array(redCount).fill(0) });
      setArrivedDrivers({ blue: false, red: Array(redCount).fill(false) });
      setRouteProgress({ blue: 0, red: Array(redCount).fill(0) });

      // Start Animation
      setIsSimulating(true);
    } catch (error) {
      console.error("Simulation failed:", error);
      alert("Failed to start simulation. Check console or backend connection.");
    } finally {
      setIsLoading(false);
    }
  };

  // --- Interaction: Click Map to Set Start ---
  const handleDeckClick = useCallback(
    (info) => {
      if (info.layer) return; // Ignore clicks on existing layers

      const { coordinate } = info;
      if (coordinate) {
        setIsSimulating(false); // Stop current simulation
        startSimulationProcess(coordinate);
      }
    },
    [isSimulating, isLoading]
  );

  // --- Interaction: Random Start Button ---
  const handleStartRandomClick = useCallback(() => {
    setIsSimulating(false);

    // Generate random coordinate within SF bounds
    const randomLng =
      Math.random() * (SF_BOUNDS.maxLng - SF_BOUNDS.minLng) + SF_BOUNDS.minLng;
    const randomLat =
      Math.random() * (SF_BOUNDS.maxLat - SF_BOUNDS.minLat) + SF_BOUNDS.minLat;

    startSimulationProcess([randomLng, randomLat]);
  }, [isSimulating, isLoading]);

  // --- Animation Loop (Game Loop) ---
  useEffect(() => {
    if (!isSimulating) return;

    const intervalId = setInterval(() => {
      // 1. Update Target Driver (Blue)
      setBlueDriver((prev) => {
        if (!prev || arrivedDrivers.blue) return prev;

        let newPos = prev.position;

        setRouteProgress((prevProg) => {
          const newProgVal =
            prevProg.blue + SIMULATION_SPEED_FACTOR * driverSpeeds.blue;
          const route = blueRoute;

          if (newProgVal >= route.length - 1) {
            if (!arrivedDrivers.blue)
              setArrivedDrivers((s) => ({ ...s, blue: true }));
            return { ...prevProg, blue: route.length - 1 };
          }

          const idx = Math.floor(newProgVal);
          const remainder = newProgVal - idx;
          const p1 = route[idx];
          const p2 = route[idx + 1];

          if (p1 && p2) {
            newPos = [
              p1[0] + (p2[0] - p1[0]) * remainder,
              p1[1] + (p2[1] - p1[1]) * remainder,
            ];
            setBlueTrajectory((t) => [...t, newPos]);
            setArrivalTimes((t) => ({
              ...t,
              blue: t.blue + SIMULATION_INTERVAL_MS / 1000,
            }));
          }

          return { ...prevProg, blue: newProgVal };
        });

        return { ...prev, position: newPos };
      });

      // 2. Update Competitors (Red)
      setRedDrivers((prevDrivers) => {
        if (prevDrivers.length === 0) return prevDrivers;
        const nextDrivers = [...prevDrivers];

        setRouteProgress((prevProg) => {
          const nextRedProgs = prevProg.red.map((prog, i) => {
            if (arrivedDrivers.red[i]) return prog;

            const route = redRoutes[i];
            const speed = driverSpeeds.red[i] || 1;
            const newProgVal = prog + SIMULATION_SPEED_FACTOR * speed;

            if (newProgVal >= route.length - 1) {
              setArrivedDrivers((s) => {
                const arr = [...s.red];
                arr[i] = true;
                return { ...s, red: arr };
              });
              return route.length - 1;
            }

            const idx = Math.floor(newProgVal);
            const remainder = newProgVal - idx;
            const p1 = route[idx];
            const p2 = route[idx + 1];

            if (p1 && p2) {
              const newPos = [
                p1[0] + (p2[0] - p1[0]) * remainder,
                p1[1] + (p2[1] - p1[1]) * remainder,
              ];
              nextDrivers[i] = { ...nextDrivers[i], position: newPos };

              setRedTrajectories((trajs) => {
                const nextTrajs = [...trajs];
                if (nextTrajs[i]) nextTrajs[i] = [...nextTrajs[i], newPos];
                return nextTrajs;
              });
              setArrivalTimes((t) => {
                const times = [...t.red];
                times[i] += SIMULATION_INTERVAL_MS / 1000;
                return { ...t, red: times };
              });
            }
            return newProgVal;
          });
          return { ...prevProg, red: nextRedProgs };
        });
        return nextDrivers;
      });
    }, SIMULATION_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [isSimulating, blueRoute, redRoutes, arrivedDrivers]);

  // --- DeckGL Layers ---
  const layers = [
    // Passenger (Green Dot)
    new ScatterplotLayer({
      id: "passenger-layer",
      data: [{ position: PASSENGER_POSITION }],
      getPosition: (d) => d.position,
      getFillColor: [0, 200, 83], // Green
      getRadius: 60,
      radiusUnits: "meters",
    }),
    // Target Driver (Blue)
    blueDriver &&
      new ScatterplotLayer({
        id: "blue-driver-layer",
        data: [blueDriver],
        getPosition: (d) => d.position,
        getFillColor: [41, 121, 255], // Blue
        getRadius: 50,
        radiusUnits: "meters",
      }),
    // Competitors (Red)
    new ScatterplotLayer({
      id: "red-drivers-layer",
      data: redDrivers,
      getPosition: (d) => d.position,
      getFillColor: [255, 82, 82], // Red
      getRadius: 45,
      radiusUnits: "meters",
    }),
    // Target Trajectory
    new PathLayer({
      id: "blue-trajectory",
      data: [{ path: blueTrajectory }],
      getPath: (d) => d.path,
      getColor: [41, 121, 255, 180],
      getWidth: 6,
      widthUnits: "pixels",
    }),
    // Competitor Trajectories
    new PathLayer({
      id: "red-trajectories",
      data: redTrajectories.map((path, i) => ({ path, id: i })),
      getPath: (d) => d.path,
      getColor: [255, 82, 82, 150],
      getWidth: 4,
      widthUnits: "pixels",
    }),
  ].filter(Boolean);

  // Time Formatter
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  };

  return (
    <div className="app-container">
      <Map
        {...viewState}
        onMove={(evt) => setViewState(evt.viewState)}
        style={{ width: "100%", height: "100%" }}
        mapStyle="mapbox://styles/mapbox/dark-v10"
        mapboxAccessToken={MAPBOX_TOKEN}
        onLoad={(e) => {
          const canvas = e.target.getCanvas();
          const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
          setMapGlContext(gl);
        }}
      >
        <DeckGL
          viewState={viewState}
          layers={layers}
          onClick={handleDeckClick}
          gl={mapGlContext}
          controller={true}
        />
      </Map>

      {/* Control Panel UI */}
      <div className="control-panel">
        <h3>WGC Simulator</h3>

        <button
          onClick={handleStartRandomClick}
          disabled={isLoading || isSimulating}
          style={{ opacity: isLoading || isSimulating ? 0.6 : 1 }}
        >
          {isLoading
            ? "Planning Routes..."
            : isSimulating
            ? "Simulating..."
            : "Start Random Simulation"}
        </button>

        <p style={{ fontSize: "0.85em", color: "#aaa", marginTop: "5px" }}>
          Hint: Click anywhere on the map to set a custom start point.
        </p>

        <hr style={{ borderColor: "#444", margin: "15px 0" }} />

        <div className="info">
          {/* Blue Driver Info */}
          <div style={{ marginBottom: "10px" }}>
            <span style={{ color: "#4da6ff", fontWeight: "bold" }}>
              ● Target Driver (WGC):{" "}
            </span>
            <span>
              {arrivedDrivers.blue
                ? `Arrived (${formatTime(arrivalTimes.blue)})`
                : arrivalTimes.blue > 0
                ? `En route: ${formatTime(arrivalTimes.blue)}`
                : "Waiting"}
            </span>
          </div>

          {/* Red Drivers Info */}
          {arrivalTimes.red.length > 0 ? (
            arrivalTimes.red.map((time, i) => (
              <div
                key={i}
                style={{
                  fontSize: "0.9em",
                  color: "#ff8080",
                  marginTop: "4px",
                }}
              >
                <span>● Competitor {i + 1}: </span>
                <span>
                  {arrivedDrivers.red[i]
                    ? `Arrived (${formatTime(time)})`
                    : `En route: ${formatTime(time)}`}
                </span>
              </div>
            ))
          ) : (
            <div style={{ color: "#888", fontStyle: "italic" }}>
              Waiting for data...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
