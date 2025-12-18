// src/services/simulationService.js

// 🔴 开关：设置为 false 时，会尝试连接真实的 Java 后端
const USE_MOCK_BACKEND = true;

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
const JAVA_BACKEND_URL = "http://localhost:8080/api/wgc/calculate"; // 你的真实后端地址

/**
 * 模拟的后端逻辑：
 * 在真实后端没写好前，我们先用 Mapbox API 帮它把路径算出来，
 * 假装这是后端算出来的结果。
 */
const mockBackendLogic = async (start, end) => {
  console.log("⚠️ Using Mock Backend Logic...");

  // 1. 模拟网络延迟 (500ms)
  await new Promise((resolve) => setTimeout(resolve, 500));

  // 2. 帮蓝色司机算路 (模拟后端 WGC 算法)
  const bluePathData = await fetchMapboxRoute(start, end);

  // 3. 生成红色司机的随机起点，并算路 (模拟后端生成竞争对手)
  const redStartPositions = [
    [-122.41, 37.8],
    [-122.395, 37.78],
    [-122.415, 37.775],
  ];

  const redPathsPromises = redStartPositions.map((pos) =>
    fetchMapboxRoute(pos, end)
  );
  const redPathsData = await Promise.all(redPathsPromises);

  // 4. 返回符合约定的 JSON 结构
  return {
    bluePath: bluePathData.route,
    blueSnappedStart: bluePathData.snappedStart,
    redPaths: redPathsData.map((r) => r.route),
    redSnappedStarts: redPathsData.map((r) => r.snappedStart), // 可选，如果需要修正起点
  };
};

// 辅助函数：直接调用 Mapbox (仅供 Mock 使用)
const fetchMapboxRoute = async (start, end) => {
  try {
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${start[0]},${start[1]};${end[0]},${end[1]}?steps=true&geometries=geojson&access_token=${MAPBOX_TOKEN}&radiuses=100;unlimited`;
    const response = await fetch(url);
    const json = await response.json();
    if (json.routes && json.routes.length > 0) {
      return {
        route: json.routes[0].geometry.coordinates,
        snappedStart: json.waypoints[0].location,
      };
    }
  } catch (error) {
    console.error("Mapbox fetch error:", error);
  }
  return { route: [], snappedStart: start };
};

/**
 * ✅ 真正暴露给 React 组件的方法
 */
export const fetchSimulationData = async (
  driverLocation,
  passengerLocation
) => {
  // 场景 A: 使用模拟数据 (当前阶段)
  if (USE_MOCK_BACKEND) {
    return await mockBackendLogic(driverLocation, passengerLocation);
  }

  // 场景 B: 连接真实 Java 后端 (未来阶段)
  // 当你同学写好后端后，把上面的 USE_MOCK_BACKEND 改为 false 即可
  try {
    const response = await fetch(JAVA_BACKEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        driverLocation,
        passengerLocation,
      }),
    });

    if (!response.ok) throw new Error("Backend connection failed");

    // 假设后端直接返回我们约定的 JSON 格式
    return await response.json();
  } catch (error) {
    console.error("Failed to fetch from Java backend:", error);
    // 如果连接失败，可以选择回退到 Mock，或者报错
    alert("连接后端失败，请检查 Java 服务是否启动");
    throw error;
  }
};
