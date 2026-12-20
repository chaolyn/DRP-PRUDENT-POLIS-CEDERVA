(() => {
  const mapElement = document.getElementById('territory-map');
  if (!mapElement) return;

  const mapStatus = document.getElementById('map-status');
  const locationStatus = document.getElementById('location-status');
  const distancePanel = document.getElementById('distance-panel');
  const routeLink = document.getElementById('community-route');
  const measureToggle = document.getElementById('measure-toggle');
  const mapOverview = document.getElementById('map-overview');
  const measurementPanel = document.getElementById('measurement-panel');
  const measurementStatus = document.getElementById('measurement-status');
  const measurementSegments = document.getElementById('measurement-segments');
  const measurementTotal = document.getElementById('measurement-total');
  const measureFinish = document.getElementById('measure-finish');

  const communities = {
    papanduva: {
      name: 'Papanduva de Baixo',
      reference: [-25.2753, -50.8699],
      color: '#a33c28',
      markerClass: 'territory-marker--papanduva',
      description: 'Localidade participante da DRP. A área destacada é ilustrativa e não representa limites oficiais.'
    },
    palmital: {
      name: 'Palmital',
      reference: [-25.38335, -50.95174],
      color: '#745293',
      markerClass: 'territory-marker--palmital',
      description: 'Localidade participante da DRP. A área destacada é ilustrativa e não representa limites oficiais.'
    }
  };

  // Troque este endereço por um provedor compatível caso a demanda do site cresça.
  const tileLayerUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const tileAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';
  const map = L.map(mapElement, {
    zoomControl: true,
    scrollWheelZoom: true,
    touchZoom: true,
    dragging: true,
    zoomSnap: 0.5,
    minZoom: 4,
    maxZoom: 18
  });
  L.control.scale({ position: 'bottomleft', metric: true, imperial: false, maxWidth: 130 }).addTo(map);
  const tileLayer = L.tileLayer(tileLayerUrl, {
    attribution: tileAttribution,
    maxZoom: 19,
    updateWhenIdle: true,
    keepBuffer: 2
  }).addTo(map);
  const areaLayers = new Map();
  const markerLayers = new Map();
  let selectedCommunityId = 'papanduva';
  let visitorLocation = null;
  let visitorLayers = null;
  let measuring = false;
  let measurementPoints = [];
  let measurementLine = null;
  let overviewBounds = null;
  let measurementMarkers = L.layerGroup().addTo(map);

  tileLayer.once('tileload', () => {
    if (mapStatus) mapStatus.textContent = '';
  });
  tileLayer.once('tileerror', () => {
    if (mapStatus) mapStatus.textContent = 'A base cartográfica não carregou. Verifique sua conexão; as áreas ilustrativas ainda podem ser consultadas.';
  });

  function setRoute(id) {
    const target = communities[id];
    const destination = `${target.reference[0]},${target.reference[1]}`;
    const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving' });
    if (visitorLocation) params.set('origin', `${visitorLocation.lat},${visitorLocation.lng}`);
    routeLink.href = `https://www.google.com/maps/dir/?${params.toString()}`;
  }

  function updateSelection(id, zoomToArea = false) {
    if (!communities[id]) return;
    selectedCommunityId = id;
    const community = communities[id];

    document.querySelectorAll('.territory-choice').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.territory === id));
    });
    document.getElementById('community-name').textContent = community.name;
    document.getElementById('community-description').textContent = community.description;
    routeLink.setAttribute('aria-label', `Abrir rota até ${community.name} no Google Maps`);
    setRoute(id);

    areaLayers.forEach((layer, layerId) => {
      const active = layerId === id;
      layer.setStyle({
        color: communities[layerId].color,
        weight: active ? 4 : 2,
        opacity: active ? 1 : 0.72,
        fillColor: communities[layerId].color,
        fillOpacity: active ? 0.34 : 0.18
      });
      if (active) layer.bringToFront();
    });
    markerLayers.forEach((layer, layerId) => {
      layer.setZIndexOffset(layerId === id ? 1000 : 0);
    });

    if (zoomToArea && areaLayers.has(id)) {
      map.fitBounds(areaLayers.get(id).getBounds(), { padding: [36, 36], maxZoom: 14 });
    }
  }

  function fitOverview() {
    if (!overviewBounds || !mapElement.clientWidth || !mapElement.clientHeight) return;
    const bounds = L.featureGroup([...areaLayers.values(), ...markerLayers.values()]).getBounds();
    const zoom = map.getBoundsZoom(bounds, false, L.point(24, 24));
    map.setView(bounds.getCenter(), zoom, { animate: false });
  }

  function showOverview() {
    if (!overviewBounds || !mapElement.clientWidth || !mapElement.clientHeight) return;
    map.stop();
    map.invalidateSize({ pan: false });
    fitOverview();
  }

  mapOverview.addEventListener('click', showOverview);

  function formatDistance(km) {
    const value = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    }).format(km);
    return km < 0.1 ? 'menos de 0,1 km' : `${value} km`;
  }

  function formatMeasuredDistance(meters) {
    if (meters < 1000) {
      return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: meters < 100 ? 1 : 0 }).format(meters)} m`;
    }
    return `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(meters / 1000)} km`;
  }

  function updateMeasurementDisplay() {
    const segments = measurementPoints.slice(1).map((point, index) =>
      measurementPoints[index].distanceTo(point)
    );
    const total = segments.reduce((sum, value) => sum + value, 0);
    measurementSegments.replaceChildren(...segments.map((distance, index) => {
      const item = document.createElement('li');
      item.textContent = `Trecho ${index + 1}: ${formatMeasuredDistance(distance)}`;
      return item;
    }));
    measurementTotal.textContent = formatMeasuredDistance(total);
    measurementStatus.textContent = measurementPoints.length < 2
      ? 'Toque ou clique no mapa para adicionar pelo menos dois pontos.'
      : `${measurementPoints.length} pontos selecionados.`;
    measureFinish.disabled = measurementPoints.length < 2 || !measuring;
  }

  function clearMeasurement() {
    measurementPoints = [];
    measurementMarkers.clearLayers();
    if (measurementLine) map.removeLayer(measurementLine);
    measurementLine = null;
    updateMeasurementDisplay();
  }

  function setMeasuring(active) {
    measuring = active;
    mapElement.classList.toggle('is-measuring', active);
    measureToggle.setAttribute('aria-pressed', String(active));
    measureToggle.textContent = active ? 'Medindo…' : (measurementPoints.length ? 'Continuar medição' : 'Medir distância');
    measurementPanel.hidden = !active && measurementPoints.length === 0;
    updateMeasurementDisplay();
  }

  // Leaflet normaliza o toque simples e o clique em `click`; não some `touchend`,
  // pois isso contaria cada toque duas vezes nos navegadores que sintetizam click.
  map.on('click', (event) => {
    if (!measuring) return;
    const point = event.latlng;
    measurementPoints.push(point);
    measurementMarkers.addLayer(L.circleMarker(point, {
      radius: 6, color: '#fffaf7', weight: 2, fillColor: '#30243f', fillOpacity: 1,
      interactive: false
    }));
    if (measurementLine) measurementLine.setLatLngs(measurementPoints);
    else measurementLine = L.polyline(measurementPoints, {
      color: '#30243f', weight: 4, opacity: 0.9, dashArray: '8 6',
      interactive: false
    }).addTo(map);
    updateMeasurementDisplay();
  });

  measureToggle.addEventListener('click', () => {
    if (measuring) return;
    if (!measurementPoints.length) clearMeasurement();
    setMeasuring(true);
  });
  measureFinish.addEventListener('click', () => setMeasuring(false));
  document.getElementById('measure-clear').addEventListener('click', () => {
    clearMeasurement();
    setMeasuring(true);
  });
  document.getElementById('measure-exit').addEventListener('click', () => {
    setMeasuring(false);
    clearMeasurement();
    setMeasuring(false);
  });

  const navToggle = document.querySelector('.nav-toggle');
  const primaryNavigation = document.getElementById('primary-navigation');
  navToggle.addEventListener('click', () => {
    const expanded = navToggle.getAttribute('aria-expanded') === 'true';
    navToggle.setAttribute('aria-expanded', String(!expanded));
    navToggle.setAttribute('aria-label', expanded ? 'Abrir navegação' : 'Fechar navegação');
    primaryNavigation.classList.toggle('is-open', !expanded);
  });
  primaryNavigation.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.setAttribute('aria-label', 'Abrir navegação');
    primaryNavigation.classList.remove('is-open');
  }));

  function distanceInKm(from, to) {
    const radians = (degrees) => degrees * Math.PI / 180;
    const [lat1, lon1] = from;
    const [lat2, lon2] = to;
    const deltaLat = radians(lat2 - lat1);
    const deltaLon = radians(lon2 - lon1);
    const a = Math.sin(deltaLat / 2) ** 2
      + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLon / 2) ** 2;
    return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function addVisitorLocation(position) {
    const { latitude, longitude, accuracy } = position.coords;
    visitorLocation = { lat: latitude, lng: longitude };
    const current = L.latLng(latitude, longitude);

    if (visitorLayers) map.removeLayer(visitorLayers);
    const accuracyCircle = L.circle(current, {
      radius: accuracy,
      color: '#30243f',
      weight: 1,
      fillColor: '#b8a2d3',
      fillOpacity: 0.16,
      interactive: false
    });
    const marker = L.circleMarker(current, {
      radius: 8,
      color: '#fffaf7',
      weight: 3,
      fillColor: '#30243f',
      fillOpacity: 1,
      title: 'Sua localização',
      alt: 'Sua localização',
      keyboard: true
    }).bindPopup('Sua localização. Esta posição fica somente nesta sessão do navegador.');
    visitorLayers = L.featureGroup([accuracyCircle, marker]).addTo(map);

    document.getElementById('distance-papanduva').textContent = formatDistance(distanceInKm([latitude, longitude], communities.papanduva.reference));
    document.getElementById('distance-palmital').textContent = formatDistance(distanceInKm([latitude, longitude], communities.palmital.reference));
    distancePanel.hidden = false;
    locationStatus.textContent = 'Sua posição foi exibida apenas nesta sessão. As coordenadas não são armazenadas.';

    setRoute(selectedCommunityId);
    const bounds = visitorLayers.getBounds();
    areaLayers.forEach((layer) => bounds.extend(layer.getBounds()));
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 10 });
  }

  document.querySelectorAll('.territory-choice').forEach((button) => {
    button.addEventListener('click', () => updateSelection(button.dataset.territory, true));
  });

  document.getElementById('locate-me').addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      locationStatus.textContent = 'Este navegador não disponibiliza geolocalização. Você ainda pode explorar as áreas e abrir as rotas.';
      return;
    }
    locationStatus.textContent = 'Aguardando a autorização do navegador para acessar sua localização…';
    navigator.geolocation.getCurrentPosition(addVisitorLocation, (error) => {
      const message = error.code === error.PERMISSION_DENIED
        ? 'A localização não foi autorizada. O mapa e as rotas continuam disponíveis.'
        : 'Não foi possível obter sua localização agora. Tente novamente ou continue explorando o mapa.';
      locationStatus.textContent = message;
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 0 });
  });

  fetch('dados/territorios.geojson')
    .then((response) => {
      if (!response.ok) throw new Error(`Falha ao carregar as áreas (${response.status}).`);
      return response.json();
    })
    .then((geojson) => {
      const features = geojson.features || [];
      const areas = features.filter((feature) => feature.properties.kind === 'area-ilustrativa');
      const points = features.filter((feature) => feature.properties.kind === 'ponto-referencia');

      areas.forEach((feature) => {
        const id = feature.properties.id;
        communities[id].description = feature.properties.summary || communities[id].description;
        const area = L.geoJSON(feature, {
          style: {
            color: communities[id].color,
            weight: 3,
            opacity: 1,
            fillColor: communities[id].color,
            fillOpacity: 0.28,
            lineJoin: 'round'
          },
          onEachFeature: (geoFeature, layer) => {
            layer.options.title = `${geoFeature.properties.name}, área ilustrativa aproximada`;
            layer.bindTooltip(geoFeature.properties.name, { sticky: true, direction: 'top' });
            layer.bindPopup(`<strong>${geoFeature.properties.name}</strong><br><span>Área ilustrativa aproximada; não representa limite oficial.</span>`);
            layer.on('click', () => updateSelection(id));
            layer.on('keypress', (event) => {
              if (event.originalEvent.key === 'Enter' || event.originalEvent.key === ' ') updateSelection(id);
            });
          }
        }).addTo(map);
        areaLayers.set(id, area);
      });

      points.forEach((feature) => {
        const id = feature.properties.id;
        const coordinates = feature.geometry.coordinates;
        const latlng = [coordinates[1], coordinates[0]];
        const marker = L.marker(latlng, {
          title: feature.properties.name,
          alt: `Ponto de referência aproximado: ${feature.properties.name}`,
          keyboard: true,
          icon: L.divIcon({
            className: `territory-marker ${communities[id].markerClass}`,
            html: '<span aria-hidden="true"></span>',
            iconSize: [26, 34],
            iconAnchor: [13, 30],
            popupAnchor: [0, -28]
          })
        }).addTo(map);
        marker.bindPopup(`<strong>${feature.properties.name}</strong><br><span>Ponto de referência aproximado; não indica o centro ou limite oficial.</span>`);
        marker.on('click', () => updateSelection(id));
        markerLayers.set(id, marker);
      });

      overviewBounds = L.featureGroup([...areaLayers.values(), ...markerLayers.values()]).getBounds();
      map.invalidateSize({ pan: false });
      fitOverview();
      updateSelection(selectedCommunityId);
      window.requestAnimationFrame(() => map.invalidateSize());
    })
    .catch((error) => {
      console.error('Não foi possível preparar o mapa da DRP:', error);
      if (mapStatus) mapStatus.textContent = 'Não foi possível carregar as áreas do mapa. Verifique sua conexão e tente novamente.';
    });

  window.addEventListener('resize', () => {
    window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));
  });
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(mapElement);
  }
})();
