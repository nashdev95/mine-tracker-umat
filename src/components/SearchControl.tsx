/**
 * SearchControl — wraps leaflet-geosearch OpenStreetMapProvider.
 * Renders a search bar inside the MapContainer and flies to results.
 * Must be rendered as a child of <MapContainer> to access the Leaflet map context.
 */
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import { GeoSearchControl, OpenStreetMapProvider } from 'leaflet-geosearch';
import 'leaflet-geosearch/dist/geosearch.css';

export function SearchControl() {
  const map = useMap();

  useEffect(() => {
    const provider = new OpenStreetMapProvider({
      params: {
        // Bias results toward Ghana for faster / more relevant results
        countrycodes: 'gh',
        addressdetails: 1,
      },
    });

    // @ts-ignore — GeoSearchControl types are incomplete in the package
    const searchControl = new GeoSearchControl({
      provider,
      style: 'bar',
      showMarker: true,
      showPopup: false,
      autoClose: true,
      retainZoomLevel: false,
      animateZoom: true,
      keepResult: true,
      searchLabel: 'Search for a town or location...',
    });

    map.addControl(searchControl);
    return () => { map.removeControl(searchControl); };
  }, [map]);

  return null;
}
