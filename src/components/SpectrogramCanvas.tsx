import { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createColorLUT } from '../utils/colorMap';
import { createSpectrumLayout, reduceSpectrum } from '../utils/spectrumLayout';

interface SpectrogramCanvasProps {
    frequencyData: Uint8Array | null;
    viewMode?: '3d' | '2d';
    frames?: Uint8Array[];
    durationSeconds?: number;
    isCapturing: boolean;
    historyLength?: number;
    autoRotate?: boolean;
    sampleRate?: number;
    logScale?: boolean;
    freqMin?: number;
    freqMax?: number;
}

// 创建文字精灵
function createTextSprite(text: string, color: string = '#00d4ff', scale: number = 1): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    canvas.width = 256;
    canvas.height = 64;

    context.fillStyle = 'transparent';
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.font = 'Bold 28px Arial';
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(25 * scale, 6.25 * scale, 1);

    return sprite;
}

// 格式化频率显示
function formatFreq(freq: number): string {
    if (freq >= 1000) {
        return `${(freq / 1000).toFixed(freq >= 10000 ? 0 : 1)}k`;
    }
    return `${Math.round(freq)}`;
}

// 对数插值
function logInterpolate(value: number, min: number, max: number): number {
    const minLog = Math.log10(Math.max(min, 1));
    const maxLog = Math.log10(max);
    const valueLog = Math.log10(Math.max(value, 1));
    return (valueLog - minLog) / (maxLog - minLog);
}

export function SpectrogramCanvas({
    frequencyData,
    viewMode: requestedMode = '3d',
    frames,
    durationSeconds,
    isCapturing,
    historyLength = 100,
    autoRotate = false,
    sampleRate = 48000,
    logScale = true,
    freqMin = 0,
    freqMax = 24000
}: SpectrogramCanvasProps) {
    const [webglUnavailable, setWebglUnavailable] = useState(false);
    const viewMode = webglUnavailable ? '2d' : requestedMode;
    const waterfallRef = useRef<HTMLCanvasElement>(null);
    const rasterRef = useRef<HTMLCanvasElement | null>(null);
    const modeRef = useRef(viewMode);
    const syncRenderLoopRef = useRef<(() => void) | null>(null);
    useEffect(() => {
        modeRef.current = viewMode;
        syncRenderLoopRef.current?.();
    }, [viewMode]);
    const containerRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const meshRef = useRef<THREE.Mesh | null>(null);
    const historyRef = useRef<Uint8Array[]>([]);
    const animationFrameRef = useRef<number | null>(null);
    const axisLabelsRef = useRef<THREE.Group | null>(null);

    const colorLUT = useMemo(() => createColorLUT(), []);

    const waterfallColors = useMemo(() => colorLUT.map(color => color.clone().convertLinearToSRGB().toArray().map(v => Math.round(v * 255))), [colorLUT]);

    const binCount = frames?.[0]?.length ?? frequencyData?.length ?? 4096;
    const layout = useMemo(() => createSpectrumLayout(binCount, sampleRate, freqMin, freqMax, logScale),
        [binCount, sampleRate, freqMin, freqMax, logScale]);

    // Initialize Three.js scene
    useEffect(() => {
        if (!containerRef.current) return;

        const container = containerRef.current;
        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);

        let renderer: THREE.WebGLRenderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true });
        } catch {
            const frame = requestAnimationFrame(() => setWebglUnavailable(true));
            return () => cancelAnimationFrame(frame);
        }

        // Scene
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x0a0a0f);
        sceneRef.current = scene;

        // Camera
        const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
        const fitDistance = (aspect: number) => Math.max(220, 145 / (Math.tan(Math.PI / 6) * Math.min(1, aspect)));
        camera.position.set(0, 80, 120).normalize().multiplyScalar(fitDistance(camera.aspect));
        camera.lookAt(0, 20, 0);
        cameraRef.current = camera;

        // Renderer
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        // OrbitControls
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.target.set(0, 20, 0);
        controls.autoRotateSpeed = 1.0;
        controls.minDistance = 50;
        controls.maxDistance = Math.max(400, fitDistance(camera.aspect) * 2);
        controls.maxPolarAngle = Math.PI / 2;
        controlsRef.current = controls;

        // Grid
        const gridHelper = new THREE.GridHelper(300, 30, 0x333344, 0x222233);
        gridHelper.position.y = -1;
        scene.add(gridHelper);

        // Handle resize
        const handleResize = () => {
            if (!containerRef.current || !cameraRef.current || !rendererRef.current) return;
            const w = Math.max(1, containerRef.current.clientWidth);
            const h = Math.max(1, containerRef.current.clientHeight);
            const oldAspect = cameraRef.current.aspect;
            const newAspect = w / h;
            if (controlsRef.current && oldAspect !== newAspect) {
                const target = controlsRef.current.target;
                cameraRef.current.position.sub(target).multiplyScalar(fitDistance(newAspect) / fitDistance(oldAspect)).add(target);
                controlsRef.current.maxDistance = Math.max(400, fitDistance(newAspect) * 2);
            }
            cameraRef.current.aspect = newAspect;
            cameraRef.current.updateProjectionMatrix();
            rendererRef.current.setSize(w, h);
        };
        const resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(container);

        // Animation loop
        const animate = () => {
            if (modeRef.current !== '3d' || document.visibilityState === 'hidden') {
                animationFrameRef.current = null;
                return;
            }
            if (controlsRef.current) controlsRef.current.update();
            if (sceneRef.current && rendererRef.current && cameraRef.current) {
                rendererRef.current.render(sceneRef.current, cameraRef.current);
            }
            animationFrameRef.current = requestAnimationFrame(animate);
        };
        const syncRenderLoop = () => {
            if (modeRef.current !== '3d' || document.visibilityState === 'hidden') {
                if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
                return;
            }
            if (animationFrameRef.current === null) animationFrameRef.current = requestAnimationFrame(animate);
        };
        syncRenderLoopRef.current = syncRenderLoop;
        syncRenderLoop();
        document.addEventListener('visibilitychange', syncRenderLoop);

        return () => {
            document.removeEventListener('visibilitychange', syncRenderLoop);
            syncRenderLoopRef.current = null;
            resizeObserver.disconnect();
            if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
            if (controlsRef.current) controlsRef.current.dispose();
            scene.traverse((child) => {
                if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Sprite) {
                    if ('geometry' in child) child.geometry.dispose();
                    const materials = Array.isArray(child.material) ? child.material : [child.material];
                    materials.forEach((material) => {
                        if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
                        material.dispose();
                    });
                }
            });
            meshRef.current = null;
            sceneRef.current = null;
            rendererRef.current = null;
            controlsRef.current = null;
            axisLabelsRef.current = null;
            renderer.dispose();
            container.removeChild(renderer.domElement);
        };
    }, []);

    // Update axis labels when frequency range or scale changes
    useEffect(() => {
        if (!sceneRef.current) return;

        // Remove old labels
        if (axisLabelsRef.current) {
            sceneRef.current.remove(axisLabelsRef.current);
            axisLabelsRef.current.traverse((child) => {
                if (child instanceof THREE.Sprite) {
                    child.material.map?.dispose();
                    child.material.dispose();
                } else if (child instanceof THREE.Line) {
                    child.geometry.dispose();
                    (child.material as THREE.Material).dispose();
                }
            });
        }

        const axisLabels = new THREE.Group();
        axisLabelsRef.current = axisLabels;

        const zExtent = 150;
        const { minFrequency: axisMin, maxFrequency: axisMax } = layout;
        if (axisMin >= axisMax) return;
        const effectiveMin = axisMin;

        // 生成频率刻度标签
        let freqTicks: number[] = [];
        if (logScale) {
            // 对数刻度
            const decades = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
            freqTicks = decades.filter(f => f >= axisMin && f <= axisMax);
        } else {
            // 线性刻度
            const range = axisMax - axisMin;
            const step = range <= 500 ? 50 : range <= 2000 ? 200 : range <= 10000 ? 1000 : 2000;
            for (let f = Math.ceil(axisMin / step) * step; f <= axisMax; f += step) {
                freqTicks.push(f);
            }
        }

        freqTicks.forEach(freq => {
            let zPos: number;
            if (logScale) {
                const t = logInterpolate(freq, effectiveMin, axisMax);
                zPos = (t - 0.5) * zExtent;
            } else {
                const t = (freq - axisMin) / (axisMax - axisMin);
                zPos = (t - 0.5) * zExtent;
            }

            const label = formatFreq(freq) + 'Hz';
            const sprite = createTextSprite(label, '#00d4ff', 0.9);
            sprite.position.set(-115, 5, zPos);
            axisLabels.add(sprite);

            // 刻度线
            const tickGeometry = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(-105, 0, zPos),
                new THREE.Vector3(-100, 0, zPos)
            ]);
            const tickMaterial = new THREE.LineBasicMaterial({ color: 0x00d4ff, opacity: 0.5, transparent: true });
            axisLabels.add(new THREE.Line(tickGeometry, tickMaterial));
        });

        // 频率轴标题
        const freqTitle = createTextSprite('频率 →', '#ffffff', 1.2);
        freqTitle.position.set(-115, 5, 85);
        axisLabels.add(freqTitle);

        // 时间轴
        const timeLabels = [
            { text: durationSeconds === undefined ? '新' : `${durationSeconds.toFixed(2)}s`, pos: 95 },
            { text: durationSeconds === undefined ? '旧' : '0s', pos: -95 }
        ];
        timeLabels.forEach(({ text, pos }) => {
            const sprite = createTextSprite(text, '#00ff88');
            sprite.position.set(pos, 5, -85);
            axisLabels.add(sprite);
        });
        const timeTitle = createTextSprite('← 时间', '#ffffff', 1.2);
        timeTitle.position.set(0, 5, -85);
        axisLabels.add(timeTitle);

        // 强度轴
        const yScale = 0.4;
        [0, 64, 128, 192, 255].forEach(value => {
            const sprite = createTextSprite(durationSeconds === undefined ? `${value}` : `${Math.round(-100 + value / 255 * 100)}`, '#ffdd00', 0.8);
            sprite.position.set(-115, value * yScale + 3, -85);
            axisLabels.add(sprite);
        });
        const intensityTitle = createTextSprite(durationSeconds === undefined ? '强度 ↑' : 'dBFS ↑', '#ffffff', 1.2);
        intensityTitle.position.set(-115, 115, -85);
        axisLabels.add(intensityTitle);

        // 坐标轴线
        const axesMaterial = new THREE.LineBasicMaterial({ color: 0x666677 });
        const axes = [
            [[-105, 0, -75], [105, 0, -75]],  // X
            [[-105, 0, -75], [-105, 0, 75]],  // Z
            [[-105, 0, -75], [-105, 110, -75]] // Y
        ];
        axes.forEach(([start, end]) => {
            const geometry = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(...start as [number, number, number]),
                new THREE.Vector3(...end as [number, number, number])
            ]);
            axisLabels.add(new THREE.Line(geometry, axesMaterial));
        });

        sceneRef.current.add(axisLabels);
    }, [layout, logScale, durationSeconds]);

    // Update autoRotate
    useEffect(() => {
        if (controlsRef.current) {
            controlsRef.current.autoRotate = autoRotate;
        }
    }, [autoRotate]);

    // Allocate geometry only when the display layout changes, never per audio frame.
    useEffect(() => {
        historyRef.current = [];
        const scene = sceneRef.current;
        if (!scene) return;
        const columns = layout.bins.length;
        if (columns < 2) return;
        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(historyLength * columns * 3);
        const colors = new Float32Array(positions.length);
        for (let t = 0; t < historyLength; t++) {
            for (let f = 0; f < columns; f++) {
                const offset = (t * columns + f) * 3;
                positions[offset] = (t / (historyLength - 1) - 0.5) * 200;
                positions[offset + 2] = layout.bins[f].z;
            }
        }
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
        const indices = new Uint32Array((historyLength - 1) * (columns - 1) * 6);
        let index = 0;
        for (let t = 0; t < historyLength - 1; t++) {
            for (let f = 0; f < columns - 1; f++) {
                const a = t * columns + f;
                indices.set([a, a + columns, a + 1, a + columns, a + columns + 1, a + 1], index);
                index += 6;
            }
        }
        geometry.setIndex(new THREE.BufferAttribute(indices, 1));
        geometry.setDrawRange(0, 0);
        // Vertex colors already encode intensity; lighting/normals add no measurement information.
        const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        meshRef.current = mesh;
        scene.add(mesh);
        return () => {
            scene.remove(mesh);
            geometry.dispose();
            material.dispose();
            if (meshRef.current === mesh) meshRef.current = null;
        };
    }, [layout, historyLength]);

    useEffect(() => {
        const mesh = meshRef.current;
        if (!frames && (!frequencyData || !isCapturing)) return;
        // Reduce each input frame once rather than scanning the full FFT history each frame.
        const history = historyRef.current;
        if (frames) {
            history.splice(0, history.length, ...frames.map(frame => reduceSpectrum(frame, layout)));
        } else if (frequencyData) history.push(reduceSpectrum(frequencyData, layout));
        if (history.length > historyLength) history.splice(0, history.length - historyLength);
        if (!mesh) return;
        const positions = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        const colors = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
        const columns = layout.bins.length;
        for (let t = 0; t < history.length; t++) {
            for (let f = 0; f < columns; f++) {
                const index = t * columns + f;
                const value = history[t][f];
                positions.setY(index, value * 0.4);
                const color = colorLUT[value];
                colors.setXYZ(index, color.r, color.g, color.b);
            }
        }
        positions.needsUpdate = true;
        colors.needsUpdate = true;
        mesh.geometry.setDrawRange(0, Math.max(0, history.length - 1) * (columns - 1) * 6);
    }, [frequencyData, isCapturing, historyLength, layout, colorLUT, frames]);

    useEffect(() => {
        if (!isCapturing && !frames) {
            historyRef.current = [];
            meshRef.current?.geometry.setDrawRange(0, 0);
        }
    }, [isCapturing, frames]);

    const drawWaterfall = useCallback(() => {
        const canvas = waterfallRef.current;
        if (!canvas) return;
        const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
        const ratio = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.fillStyle = '#0a0a0f'; ctx.fillRect(0, 0, width, height);
        const left = 55, top = 28, w = Math.max(1, width - left - 15), h = Math.max(1, height - top - 32);
        const history = historyRef.current;
        const rows = frames ? Math.max(1, history.length) : historyLength;
        const columns = layout.bins.length;
        if (columns && history.length) {
            const raster = rasterRef.current ??= document.createElement('canvas');
            raster.width = columns; raster.height = history.length;
            const rasterContext = raster.getContext('2d')!;
            const image = rasterContext.createImageData(columns, history.length);
            for (let t = 0; t < history.length; t++) {
                for (let f = 0; f < columns; f++) {
                    const color = waterfallColors[history[t][f]];
                    const offset = ((history.length - 1 - t) * columns + f) * 4;
                    image.data[offset] = color[0]; image.data[offset + 1] = color[1];
                    image.data[offset + 2] = color[2]; image.data[offset + 3] = 255;
                }
            }
            rasterContext.putImageData(image, 0, 0);
            ctx.imageSmoothingEnabled = false;
            // Stretch one raster column per frequency band, preserving logarithmic spacing.
            for (let f = 0; f < columns; f++) {
                const x = left + (layout.bins[f].z / 150 + 0.5) * w;
                const end = f + 1 < columns ? left + (layout.bins[f + 1].z / 150 + 0.5) * w : left + w;
                ctx.drawImage(raster, f, 0, 1, history.length, x, top, Math.max(1, end - x), history.length / rows * h);
            }
        }
        ctx.font = '12px sans-serif'; ctx.fillStyle = '#a0a0b0';
        const min = layout.minFrequency, max = layout.maxFrequency;
        for (let i = 0; i <= 4; i++) {
            const frequency = logScale ? min * (max / min) ** (i / 4) : min + (max - min) * i / 4;
            ctx.fillText(`${formatFreq(frequency)}Hz`, Math.max(left, left + w * i / 4 - 22), height - 10);
        }
        ctx.fillText(durationSeconds === undefined ? '新' : `${durationSeconds.toFixed(2)}s`, 2, top + 12);
        ctx.fillText(durationSeconds === undefined ? '旧' : '0s', 2, top + h - 2);
        ctx.fillText(durationSeconds === undefined ? '颜色：相对强度 0–255 · 时间 ↑' : '颜色：−100 至 0 dBFS · 时间 ↑', left, 16);
    }, [durationSeconds, frames, historyLength, layout, logScale, waterfallColors]);

    useEffect(() => {
        const canvas = waterfallRef.current;
        if (!canvas || viewMode !== '2d') return;
        const observer = new ResizeObserver(drawWaterfall);
        observer.observe(canvas);
        drawWaterfall();
        return () => observer.disconnect();
    }, [drawWaterfall, viewMode]);

    useEffect(() => {
        if (viewMode !== '2d') return;
        void frequencyData;
        void isCapturing;
        drawWaterfall();
    }, [drawWaterfall, frequencyData, frames, isCapturing, viewMode]);

    return <>
        <div ref={containerRef} role="img" aria-label="3D 频谱图：时间、频率、强度，可拖动旋转"
            style={{ position: 'absolute', inset: 0, visibility: viewMode === '3d' ? 'visible' : 'hidden' }} />
        <canvas ref={waterfallRef} role="img" aria-label="2D 瀑布频谱图：横轴频率，纵轴时间，颜色表示强度"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: viewMode === '2d' ? 'block' : 'none' }} />
        {webglUnavailable && requestedMode === '3d' && (
            <small role="status" style={{ position: 'absolute', right: 8, bottom: 4 }}>
                此设备无法开启 3D，已显示 2D 瀑布频谱图。
            </small>
        )}
    </>;
}
