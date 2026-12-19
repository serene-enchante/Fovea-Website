import assert from 'node:assert/strict';
import test from 'node:test';

import { canvasToPdfBlob, canvasToTiffBlob, geojsonToGpx, geojsonToKml } from '../scripts/services/format-converters.js';

const features = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            properties: { name: 'A & B' },
            geometry: { type: 'Point', coordinates: [-123.1, 44.1] }
        },
        {
            type: 'Feature',
            properties: { zid: '04' },
            geometry: { type: 'Polygon', coordinates: [[[-123.2, 44], [-123, 44], [-123, 44.2], [-123.2, 44]]] }
        }
    ]
};

test('converts GeoJSON features to KML with escaped labels', () => {
    const kml = geojsonToKml(features, 'Export & Map');

    assert.match(kml, /<name>Export &amp; Map<\/name>/);
    assert.match(kml, /<name>A &amp; B<\/name>/);
    assert.match(kml, /<Point><coordinates>-123\.1,44\.1<\/coordinates><\/Point>/);
    assert.match(kml, /<Polygon>/);
});

test('converts GeoJSON points and polygons to GPX waypoints and tracks', () => {
    const gpx = geojsonToGpx(features, 'Export & Map');

    assert.match(gpx, /<name>Export &amp; Map<\/name>/);
    assert.match(gpx, /<wpt lat="44\.1" lon="-123\.1">/);
    assert.match(gpx, /<trk>\s*<name>04<\/name>/);
    assert.match(gpx, /<trkpt lat="44" lon="-123\.2"\/>/);
});

test('encodes canvas pixels as an RGB TIFF', async () => {
    const canvas = {
        width: 1,
        height: 1,
        getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray([12, 34, 56, 255]) }) })
    };

    const blob = canvasToTiffBlob(canvas);
    const bytes = new Uint8Array(await blob.arrayBuffer());

    assert.equal(blob.type, 'image/tiff');
    assert.deepEqual([...bytes.slice(0, 11)], [0x49, 0x49, 42, 0, 11, 0, 0, 0, 12, 34, 56]);
});

test('embeds ISO 32000-2 GeoPDF viewport metadata when canvas has geoReference', () => {
    const written = [];
    const subscribers = {};
    class FakeJsPdf {
        constructor() {
            this.internal = {
                scaleFactor: 72 / 25.4,
                pageSize: { getWidth: () => 297, getHeight: () => 210 },
                events: {
                    subscribe: (event, fn) => {
                        subscribers[event] = fn;
                    }
                },
                write: chunk => written.push(chunk)
            };
        }
        addImage() {}
        setProperties() {}
        output(type) {
            assert.equal(type, 'blob');
            subscribers.putPage?.({ pageNumber: 1 });
            return { type: 'application/pdf', written };
        }
    }

    const canvas = {
        width: 4000,
        height: 3000,
        toDataURL: () => 'data:image/jpeg;base64,test',
        geoReference: {
            modelPixelScale: [25000 / 3800, 17000 / 2500, 0],
            modelTiepoint: [100, 280, 0, -13715000, 5482000, 0],
            projectedCrs: 3857,
            mapFrame: { x: 100, y: 280, width: 3800, height: 2500 }
        }
    };

    const result = canvasToPdfBlob(canvas, FakeJsPdf, { filename: 'Eugene-06-wgs84.pdf' });
    assert.equal(result.written.length, 1);
    const vp = result.written[0];
    assert.match(vp, /^\/VP \[ << \/Type \/Viewport \/BBox \[ 21\.0472 43\.6535 820\.8425 539\.7165 \]/);
    assert.match(vp, /\/Type \/Measure \/Subtype \/GEO/);
    assert.match(vp, /\/GPTS \[ 43\.9971\d+ -123\.2039\d+ 44\.1068\d+ -123\.2039\d+ 44\.1068\d+ -122\.9793\d+ 43\.9971\d+ -122\.9793\d+ \]/);
    assert.match(vp, /\/LPTS \[ 0 0 0 1 1 1 1 0 \]/);
    assert.match(vp, /\/Type \/PROJCS \/EPSG 3857 \/WKT \(PROJCS\["WGS 84 \/ Pseudo-Mercator"/);
});

test('omits GeoPDF metadata when canvas lacks a supported geoReference', () => {
    const written = [];
    const subscribers = {};
    class FakeJsPdf {
        constructor() {
            this.internal = {
                scaleFactor: 72 / 25.4,
                pageSize: { getWidth: () => 297, getHeight: () => 210 },
                events: { subscribe: (event, fn) => { subscribers[event] = fn; } },
                write: chunk => written.push(chunk)
            };
        }
        addImage() {}
        setProperties() {}
        output() {
            subscribers.putPage?.({ pageNumber: 1 });
            return { written };
        }
    }

    const canvas = {
        width: 4000,
        height: 3000,
        toDataURL: () => 'data:image/jpeg;base64,test'
    };

    const result = canvasToPdfBlob(canvas, FakeJsPdf);
    assert.equal(result.written.length, 0);
});
