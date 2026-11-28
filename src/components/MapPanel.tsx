import { useCallback, useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { Polygon } from 'geojson';
import * as turf from '@turf/turf';
import 'leaflet/dist/leaflet.css';
import { SearchControl } from './SearchControl';
import L from 'leaflet';
import iconUrl from 'leaflet/dist/images/marker-icon.png';
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png';
import shadowUrl from 'leaflet/dist/images/marker-shadow.png';
// @ts-ignore
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl, iconRetinaUrl, shadowUrl });

export interface AoiValue { geojson: Polygon; areaHa: number; }
export interface MapPanelProps {
  onAoiChange: (aoi: AoiValue | null) => void;
  tileUrl?: string;
  tileStale?: boolean;
  previewPolygon?: number[][] | null;
}

type DrawMode = 'idle' | 'polygon' | 'rectangle';

const TARKWA: [number, number] = [5.3, -2.0];
const ZOOM = 12;
const GOOGLE_HYBRID = 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';
const ESRI_ROADS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';
const PREVIEW_STYLE: L.PathOptions = { color: '#10b981', weight: 2, dashArray: '6 4', fillOpacity: 0.1 };
const FINAL_STYLE: L.PathOptions  = { color: '#10b981', weight: 2, fillOpacity: 0.15 };
const VERTEX_STYLE: L.CircleMarkerOptions = { radius: 5, color: '#10b981', fillColor: '#fff', fillOpacity: 1, weight: 2 };
const HOVER_STYLE: L.CircleMarkerOptions  = { radius: 7, color: '#f59e0b', fillColor: '#f59e0b', fillOpacity: 0.8, weight: 2 };

interface DrawEngineProps {
  drawMode: DrawMode;
  onShapeComplete: (geojson: Polygon, areaHa: number) => void;
  onError: (msg: string | null) => void;
  onAreaPreview: (ha: number | null) => void;
  clearSignal: number;
  onClearDone: () => void;
  onPointCount: (n: number) => void;
  finishRef: React.MutableRefObject<(() => void) | null>;
}

function DrawEngine({ drawMode, onShapeComplete, onError, onAreaPreview, onPointCount, clearSignal, onClearDone, finishRef }: DrawEngineProps) {
  const map = useMap();
  const layerGroup = useRef<L.LayerGroup>(L.layerGroup());
  const vertexGroup = useRef<L.LayerGroup>(L.layerGroup());
  const pointsRef   = useRef<L.LatLng[]>([]);
  const polylineRef = useRef<L.Polyline | null>(null);
  const previewRef  = useRef<L.Polyline | null>(null);
  const finalPolygonRef = useRef<L.Polygon | null>(null);
  const rectStartRef    = useRef<L.LatLng | null>(null);
  const rectPreviewRef  = useRef<L.Rectangle | null>(null);
  const modeRef = useRef<DrawMode>('idle');
  modeRef.current = drawMode;

  useEffect(() => {
    finishRef.current = () => {
      if (pointsRef.current.length >= 3) {
        finishPolygon([...pointsRef.current]);
        pointsRef.current = [];
        onPointCount(0);
      }
    };
  });

  function clearAll() {
    layerGroup.current.clearLayers();
    vertexGroup.current.clearLayers();
    pointsRef.current = [];
    polylineRef.current = null;
    previewRef.current = null;
    finalPolygonRef.current = null;
    rectStartRef.current = null;
    rectPreviewRef.current = null;
    onAreaPreview(null);
    onPointCount(0);
    onError(null);
  }

  function addVertex(latlng: L.LatLng, isFirst: boolean) {
    const marker = L.circleMarker(latlng, isFirst ? HOVER_STYLE : VERTEX_STYLE);
    vertexGroup.current.addLayer(marker);
    return marker;
  }

  function buildPolygonGeoJSON(latlngs: L.LatLng[]): Polygon {
    const coords = latlngs.map(ll => [ll.lng, ll.lat] as [number, number]);
    coords.push(coords[0]!);
    return { type: 'Polygon', coordinates: [coords] };
  }

  function finishPolygon(points: L.LatLng[]) {
    if (points.length < 3) { onError('Draw at least 3 points to form a polygon.'); return; }
    const geojson = buildPolygonGeoJSON(points);
    const feature = turf.feature(geojson);
    const areaMsq = turf.area(feature);
    const areaHa  = areaMsq / 10_000;
    layerGroup.current.clearLayers();
    vertexGroup.current.clearLayers();
    finalPolygonRef.current = L.polygon(points, FINAL_STYLE).addTo(layerGroup.current);
    if (areaHa < 0.5) {
      onError('Area is too small (minimum 0.5 ha). Try a larger polygon.');
      onAreaPreview(null);
      onShapeComplete(geojson, areaHa);
    } else {
      onError(null);
      onShapeComplete(geojson, areaHa);
    }
  }

  useEffect(() => { if (clearSignal === 0) return; clearAll(); onClearDone(); }, [clearSignal]); // eslint-disable-line

  useEffect(() => {
    const container = map.getContainer();
    container.style.cursor = drawMode !== 'idle' ? 'crosshair' : '';
  }, [drawMode, map]);

  useEffect(() => {
    layerGroup.current.addTo(map);
    vertexGroup.current.addTo(map);
    return () => { layerGroup.current.remove(); vertexGroup.current.remove(); };
  }, [map]);

  useMapEvents({
    click(e) {
      const mode = modeRef.current;
      if (mode === 'polygon') {
        const pts = pointsRef.current;
        pts.push(e.latlng);
        onPointCount(pts.length);
        if (pts.length === 1) {
          vertexGroup.current.clearLayers();
          addVertex(pts[0]!, true);
        } else {
          vertexGroup.current.clearLayers();
          pts.forEach((pt, i) => addVertex(pt, i === 0));
          if (polylineRef.current) polylineRef.current.remove();
          polylineRef.current = L.polyline(pts, { color: '#10b981', weight: 2, dashArray: '6 4' });
          layerGroup.current.clearLayers();
          layerGroup.current.addLayer(polylineRef.current);
        }
        if (pts.length >= 3) {
          const areaMsq = turf.area(turf.feature(buildPolygonGeoJSON(pts)));
          onAreaPreview(areaMsq / 10_000);
        }
      }
      if (mode === 'rectangle') {
        if (!rectStartRef.current) {
          rectStartRef.current = e.latlng;
        } else {
          const bounds = L.latLngBounds(rectStartRef.current, e.latlng);
          if (rectPreviewRef.current) rectPreviewRef.current.remove();
          rectPreviewRef.current = null;
          rectStartRef.current = null;
          layerGroup.current.clearLayers();
          const sw = bounds.getSouthWest(); const ne = bounds.getNorthEast();
          const nw = L.latLng(ne.lat, sw.lng); const se = L.latLng(sw.lat, ne.lng);
          const pts = [sw, nw, ne, se];
          finalPolygonRef.current = L.polygon(pts, FINAL_STYLE).addTo(layerGroup.current);
          const geojson = buildPolygonGeoJSON(pts);
          const feature = turf.feature(geojson);
          const areaHa = turf.area(feature) / 10_000;
          if (areaHa < 0.5) { onError('Area is too small (minimum 0.5 ha). Try a larger rectangle.'); onAreaPreview(null); }
          else { onError(null); onShapeComplete(geojson, areaHa); }
        }
      }
    },
    mousemove(e) {
      const mode = modeRef.current;
      if (mode === 'polygon' && pointsRef.current.length > 0) {
        const pts = [...pointsRef.current, e.latlng];
        if (previewRef.current) previewRef.current.setLatLngs(pts);
        else { previewRef.current = L.polyline(pts, { color: '#10b981', weight: 1, dashArray: '4 4', opacity: 0.5 }); layerGroup.current.addLayer(previewRef.current); }
        if (pts.length >= 3) { const areaMsq = turf.area(turf.feature(buildPolygonGeoJSON(pts))); onAreaPreview(areaMsq / 10_000); }
      }
      if (mode === 'rectangle' && rectStartRef.current) {
        const bounds = L.latLngBounds(rectStartRef.current, e.latlng);
        if (rectPreviewRef.current) { rectPreviewRef.current.setBounds(bounds); }
        else { rectPreviewRef.current = L.rectangle(bounds, PREVIEW_STYLE); layerGroup.current.addLayer(rectPreviewRef.current); }
        const sw = bounds.getSouthWest(); const ne = bounds.getNorthEast();
        const nw = L.latLng(ne.lat, sw.lng); const se = L.latLng(sw.lat, ne.lng);
        const areaHa = turf.area(turf.feature(buildPolygonGeoJSON([sw, nw, ne, se]))) / 10_000;
        onAreaPreview(areaHa);
      }
    },
    dblclick(e) {
      if (modeRef.current === 'polygon' && pointsRef.current.length >= 3) {
        e.originalEvent.preventDefault();
        finishPolygon([...pointsRef.current]);
        pointsRef.current = [];
      }
    },
  });
  return null;
}

// ── Preview polygon from supervisor coordinate input ──────────────────────────

interface PreviewLayerProps { coordinates: number[][]; onFitDone: () => void; }

function PreviewLayer({ coordinates, onFitDone }: PreviewLayerProps) {
  const map = useMap();
  useEffect(() => {
    if (coordinates.length < 3) return;
    const latlngs: L.LatLng[] = coordinates.map(c => L.latLng(c[1]!, c[0]!));
    const previewLayer = L.polygon(latlngs, FINAL_STYLE);
    previewLayer.addTo(map);
    const bounds = L.latLngBounds(latlngs);
    map.fitBounds(bounds, { padding: [40, 40] });
    onFitDone();
    return () => { previewLayer.remove(); };
  }, [coordinates, map, onFitDone]);
  return null;
}

// ── Main export ───────────────────────────────────────────────────────────────

export function MapPanel({ onAoiChange, tileUrl, tileStale = false, previewPolygon }: MapPanelProps) {
  const [drawMode, setDrawMode]   = useState<DrawMode>('idle');
  const [error,    setError]      = useState<string | null>(null);
  const [areaHa,   setAreaHa]     = useState<number | null>(null);
  const [clearSignal, setClearSignal] = useState(0);
  const [pointCount,  setPointCount]  = useState(0);
  const finishRef = useRef<(() => void) | null>(null);

  const handleAreaPreview = useCallback((ha: number | null) => { setAreaHa(ha); }, []);

  function handleShapeComplete(geojson: Polygon, ha: number) {
    setDrawMode('idle');
    setPointCount(0);
    setAreaHa(ha);
    if (ha >= 0.5) { onAoiChange({ geojson, areaHa: ha }); setError(null); }
  }

  function handleClear() {
    setClearSignal(s => s + 1);
    setPointCount(0);
    setDrawMode('idle');
    onAoiChange(null);
  }

  const showGeeTile = Boolean(tileUrl) && !tileStale;

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-700 flex-shrink-0">
        <span className="text-slate-400 text-xs mr-1">Draw:</span>
        <button onClick={() => { setDrawMode(drawMode === 'polygon' ? 'idle' : 'polygon'); setPointCount(0); }}
          className={`px-3 py-1 text-xs rounded font-medium transition ${drawMode === 'polygon' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}>
          Polygon
        </button>
        <button onClick={() => { setDrawMode(drawMode === 'rectangle' ? 'idle' : 'rectangle'); setPointCount(0); }}
          className={`px-3 py-1 text-xs rounded font-medium transition ${drawMode === 'rectangle' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}>
          Rectangle
        </button>

        {/* Close polygon — appears in toolbar once 3+ points are drawn */}
        {drawMode === 'polygon' && pointCount >= 3 && (
          <button onClick={() => finishRef.current?.()}
            className="px-3 py-1 text-xs rounded font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition animate-pulse">
            Close polygon
          </button>
        )}

        <button onClick={handleClear}
          className="px-3 py-1 text-xs rounded font-medium bg-slate-700 text-slate-300 hover:bg-slate-600 transition ml-auto">
          Clear
        </button>

        {drawMode === 'polygon' && (
          <span className="text-slate-400 text-xs ml-2 hidden sm:block">
            Click to add points &mdash; use Close polygon or double-click to finish
          </span>
        )}
        {drawMode === 'rectangle' && (
          <span className="text-slate-400 text-xs ml-2 hidden sm:block">
            Click once to set corner, click again to finish
          </span>
        )}
      </div>

      {/* Map */}
      <div className="relative flex-1 min-h-0">
        <MapContainer center={TARKWA} zoom={ZOOM} style={{ height: '100%', width: '100%' }} scrollWheelZoom doubleClickZoom={false}>
          {/* Google Hybrid basemap */}
          <TileLayer url={GOOGLE_HYBRID} attribution="&copy; Google" maxZoom={20} />
          {/* Esri roads overlay */}
          <TileLayer url={ESRI_ROADS} attribution="&copy; Esri" maxZoom={20} opacity={0.85} />
          {/* Location search bar */}
          <SearchControl />
          {/* GEE heatmap overlay */}
          {showGeeTile && <TileLayer url={tileUrl!} opacity={0.8} />}
          {/* Custom draw engine */}
          <DrawEngine
            drawMode={drawMode}
            onShapeComplete={handleShapeComplete}
            onError={setError}
            onAreaPreview={handleAreaPreview}
            onPointCount={setPointCount}
            clearSignal={clearSignal}
            onClearDone={() => { setAreaHa(null); setError(null); setPointCount(0); onAoiChange(null); }}
            finishRef={finishRef}
          />
          {/* Preview polygon from supervisor coordinate input */}
          {previewPolygon && previewPolygon.length >= 3 && (
            <PreviewLayer coordinates={previewPolygon} onFitDone={() => {}} />
          )}
        </MapContainer>
      </div>

      {/* Status strip */}
      {(areaHa !== null || error !== null) && (
        <div className="px-3 py-1.5 bg-slate-800 border-t border-slate-700 text-sm flex items-center gap-3 flex-shrink-0">
          {areaHa !== null && areaHa >= 0.5 && (
            <>
              <span className="text-emerald-400 font-medium">{areaHa.toFixed(2)} ha</span>
              <span className="text-slate-600 text-xs select-none mx-0.5">|</span>
              <span className="text-emerald-300 text-xs">{(areaHa / 100).toFixed(3)} sq km</span>
              <span className="text-slate-600 text-xs select-none mx-0.5">|</span>
              <span className="text-slate-500 text-xs">max 500 sq km</span>
            </>
          )}
          {error !== null && (
            <span className="text-red-400 text-xs">{error}</span>
          )}
        </div>
      )}
    </div>
  );
}