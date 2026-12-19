export function geojsonToKml(geojson, docName = "Map Data") {
    function esc(str) {
        if (str === null || str === undefined) return "";
        return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function coordsToKml(coords) {
        return coords.map(c => `${c[0]},${c[1]}${c[2] !== undefined ? ',' + c[2] : ''}`).join(' ');
    }

    function geometryToKml(geom) {
        if (!geom) return '';
        switch (geom.type) {
            case 'Point':
                return `<Point><coordinates>${geom.coordinates[0]},${geom.coordinates[1]}</coordinates></Point>`;
            case 'LineString':
                return `<LineString><coordinates>${coordsToKml(geom.coordinates)}</coordinates></LineString>`;
            case 'Polygon':
                return `<Polygon>${geom.coordinates.map((ring, i) => 
                    i === 0 
                        ? `<outerBoundaryIs><LinearRing><coordinates>${coordsToKml(ring)}</coordinates></LinearRing></outerBoundaryIs>`
                        : `<innerBoundaryIs><LinearRing><coordinates>${coordsToKml(ring)}</coordinates></LinearRing></innerBoundaryIs>`
                ).join('')}</Polygon>`;
            case 'MultiPolygon':
                return `<MultiGeometry>${geom.coordinates.map(polyCoords => 
                    geometryToKml({ type: 'Polygon', coordinates: polyCoords })
                ).join('')}</MultiGeometry>`;
            case 'MultiPoint':
                return `<MultiGeometry>${geom.coordinates.map(ptCoords => 
                    geometryToKml({ type: 'Point', coordinates: ptCoords })
                ).join('')}</MultiGeometry>`;
            case 'MultiLineString':
                return `<MultiGeometry>${geom.coordinates.map(lineCoords => 
                    geometryToKml({ type: 'LineString', coordinates: lineCoords })
                ).join('')}</MultiGeometry>`;
            case 'GeometryCollection':
                return `<MultiGeometry>${geom.geometries.map(g => geometryToKml(g)).join('')}</MultiGeometry>`;
            default:
                return '';
        }
    }

    const features = geojson.type === 'FeatureCollection' ? geojson.features : (geojson.type === 'Feature' ? [geojson] : []);
    
    const kmlPlacemarks = features.map(f => {
        const props = f.properties || {};
        const title = esc(props.name || props.zid || props.cid || props.title || "Feature");
        const descData = Object.entries(props)
            .map(([k, v]) => `<b>${esc(k)}:</b> ${esc(v)}`)
            .join('<br/>');
        return `
    <Placemark>
      <name>${title}</name>
      <description><![CDATA[${descData}]]></description>
      ${geometryToKml(f.geometry)}
    </Placemark>`;
    }).join('');

    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(docName)}</name>${kmlPlacemarks}
  </Document>
</kml>`;
}

export function geojsonToGpx(geojson, docName = "Map Data") {
    function esc(str) {
        if (str === null || str === undefined) return "";
        return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    const features = geojson.type === 'FeatureCollection' ? geojson.features : (geojson.type === 'Feature' ? [geojson] : []);
    let gpxWpts = "";
    let gpxTrks = "";

    features.forEach(f => {
        const props = f.properties || {};
        const title = esc(props.name || props.zid || props.cid || props.title || "Feature");
        const geom = f.geometry;
        if (!geom) return;

        function processLine(coords, trkName) {
            const pts = coords.map(c => `<trkpt lat="${c[1]}" lon="${c[0]}"/>`).join('\n        ');
            return `
  <trk>
    <name>${trkName}</name>
    <trkseg>
        ${pts}
    </trkseg>
  </trk>`;
        }

        if (geom.type === 'Point') {
            gpxWpts += `
  <wpt lat="${geom.coordinates[1]}" lon="${geom.coordinates[0]}">
    <name>${title}</name>
  </wpt>`;
        } else if (geom.type === 'LineString') {
            gpxTrks += processLine(geom.coordinates, title);
        } else if (geom.type === 'MultiLineString') {
            geom.coordinates.forEach((line, idx) => {
                gpxTrks += processLine(line, `${title} (${idx + 1})`);
            });
        } else if (geom.type === 'Polygon') {
            geom.coordinates.forEach((ring, idx) => {
                const ringName = idx === 0 ? title : `${title} (Hole ${idx})`;
                gpxTrks += processLine(ring, ringName);
            });
        } else if (geom.type === 'MultiPolygon') {
            geom.coordinates.forEach((poly, polyIdx) => {
                poly.forEach((ring, ringIdx) => {
                    const ringName = ringIdx === 0 ? `${title} (Part ${polyIdx + 1})` : `${title} (Part ${polyIdx + 1} Hole ${ringIdx})`;
                    gpxTrks += processLine(ring, ringName);
                });
            });
        }
    });

    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Fovea Web Map" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${esc(docName)}</name>
  </metadata>${gpxWpts}${gpxTrks}
</gpx>`;
}

export function canvasToTiffBlob(canvas, geoReference = canvas.geoReference) {
    const width = canvas.width;
    const height = canvas.height;
    const ctx = canvas.getContext("2d");
    const imgData = ctx.getImageData(0, 0, width, height);
    const rgba = imgData.data;

    const numPixels = width * height;
    const rgb = new Uint8Array(numPixels * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
        rgb[j] = rgba[i];       // R
        rgb[j + 1] = rgba[i + 1]; // G
        rgb[j + 2] = rgba[i + 2]; // B
    }

    const imageByteCount = rgb.length;
    const hasGeoReference = Boolean(
        geoReference
        && Array.isArray(geoReference.modelPixelScale)
        && geoReference.modelPixelScale.length === 3
        && geoReference.modelPixelScale.every(Number.isFinite)
        && Array.isArray(geoReference.modelTiepoint)
        && geoReference.modelTiepoint.length === 6
        && geoReference.modelTiepoint.every(Number.isFinite)
        && Number.isInteger(geoReference.projectedCrs)
    );
    const headerSize = 8;
    const ifdOffset = headerSize + imageByteCount;
    const numEntries = hasGeoReference ? 15 : 12;
    const ifdSize = 2 + (numEntries * 12) + 4;
    const valueDataOffset = ifdOffset + ifdSize;

    // Value offsets for multi-byte tags
    const bitsOffset = valueDataOffset; // 6 bytes (3 * uint16)
    const xResOffset = bitsOffset + 6;  // 8 bytes (2 * uint32: 400, 1)
    const yResOffset = xResOffset + 8;  // 8 bytes (2 * uint32: 400, 1)
    const geoDataOffset = yResOffset + 8;
    const pixelScaleOffset = geoDataOffset;
    const tiepointOffset = pixelScaleOffset + (hasGeoReference ? 24 : 0);
    const geoKeyDirectoryOffset = tiepointOffset + (hasGeoReference ? 48 : 0);

    const totalSize = geoKeyDirectoryOffset + (hasGeoReference ? 32 : 0);
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    const u8 = new Uint8Array(buffer);

    // TIFF Header ("II" Little Endian)
    u8[0] = 0x49; u8[1] = 0x49;
    view.setUint16(2, 42, true);
    view.setUint32(4, ifdOffset, true);

    // Write RGB Pixels
    u8.set(rgb, headerSize);

    // BitsPerSample values (8, 8, 8)
    view.setUint16(bitsOffset, 8, true);
    view.setUint16(bitsOffset + 2, 8, true);
    view.setUint16(bitsOffset + 4, 8, true);

    // XResolution (400 / 1 -> 400 DPI)
    view.setUint32(xResOffset, 400, true);
    view.setUint32(xResOffset + 4, 1, true);

    // YResolution (400 / 1 -> 400 DPI)
    view.setUint32(yResOffset, 400, true);
    view.setUint32(yResOffset + 4, 1, true);

    if (hasGeoReference) {
        geoReference.modelPixelScale.forEach((value, index) => {
            view.setFloat64(pixelScaleOffset + (index * 8), value, true);
        });
        geoReference.modelTiepoint.forEach((value, index) => {
            view.setFloat64(tiepointOffset + (index * 8), value, true);
        });
        // ModelType=Projected, RasterType=PixelIsArea, and the projected CRS.
        [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, geoReference.projectedCrs]
            .forEach((value, index) => view.setUint16(geoKeyDirectoryOffset + (index * 2), value, true));
    }

    // IFD Tags
    let p = ifdOffset;
    view.setUint16(p, numEntries, true); p += 2;

    function writeTag(tag, type, count, value) {
        view.setUint16(p, tag, true);
        view.setUint16(p + 2, type, true);
        view.setUint32(p + 4, count, true);
        view.setUint32(p + 8, value, true);
        p += 12;
    }

    writeTag(256, 4, 1, width);               // ImageWidth
    writeTag(257, 4, 1, height);              // ImageLength
    writeTag(258, 3, 3, bitsOffset);          // BitsPerSample
    writeTag(259, 3, 1, 1);                   // Compression = 1 (Uncompressed)
    writeTag(262, 3, 1, 2);                   // PhotometricInterpretation = 2 (RGB)
    writeTag(273, 4, 1, headerSize);          // StripOffsets
    writeTag(277, 3, 1, 3);                   // SamplesPerPixel = 3
    writeTag(278, 4, 1, height);              // RowsPerStrip
    writeTag(279, 4, 1, imageByteCount);      // StripByteCounts
    writeTag(282, 5, 1, xResOffset);          // XResolution (400 DPI)
    writeTag(283, 5, 1, yResOffset);          // YResolution (400 DPI)
    writeTag(296, 3, 1, 2);                   // ResolutionUnit = 2 (Inch)
    if (hasGeoReference) {
        writeTag(33550, 12, 3, pixelScaleOffset);       // ModelPixelScaleTag
        writeTag(33922, 12, 6, tiepointOffset);         // ModelTiepointTag
        writeTag(34735, 3, 16, geoKeyDirectoryOffset);  // GeoKeyDirectoryTag
    }

    view.setUint32(p, 0, true);

    return new Blob([buffer], { type: "image/tiff" });
}

const WEB_MERCATOR_RADIUS = 6378137;
const EPSG_3857_WKT = 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]';

function webMercatorToWgs84(x, y) {
    return {
        lng: (x / WEB_MERCATOR_RADIUS) * (180 / Math.PI),
        lat: (2 * Math.atan(Math.exp(y / WEB_MERCATOR_RADIUS)) - Math.PI / 2) * (180 / Math.PI)
    };
}

function resolveGeoPdfMetadata(canvas, geoReference) {
    if (
        !geoReference
        || !Array.isArray(geoReference.modelPixelScale)
        || geoReference.modelPixelScale.length < 2
        || !geoReference.modelPixelScale.slice(0, 2).every(v => Number.isFinite(v) && v > 0)
        || !Array.isArray(geoReference.modelTiepoint)
        || geoReference.modelTiepoint.length < 5
        || !geoReference.modelTiepoint.slice(0, 5).every(Number.isFinite)
        || geoReference.projectedCrs !== 3857
        || !Number.isFinite(canvas?.width) || canvas.width <= 0
        || !Number.isFinite(canvas?.height) || canvas.height <= 0
    ) {
        return null;
    }

    const [scaleX, scaleY] = geoReference.modelPixelScale;
    const [tiePxX, tiePxY, , tieMapX, tieMapY] = geoReference.modelTiepoint;
    const frame = geoReference.mapFrame;
    const hasFrame = Boolean(
        frame
        && Number.isFinite(frame.x) && Number.isFinite(frame.y)
        && Number.isFinite(frame.width) && frame.width > 0
        && Number.isFinite(frame.height) && frame.height > 0
    );
    const frameX = hasFrame ? frame.x : 0;
    const frameY = hasFrame ? frame.y : 0;
    const frameW = hasFrame ? frame.width : canvas.width;
    const frameH = hasFrame ? frame.height : canvas.height;

    const minX = tieMapX + (frameX - tiePxX) * scaleX;
    const maxX = tieMapX + (frameX + frameW - tiePxX) * scaleX;
    const maxY = tieMapY - (frameY - tiePxY) * scaleY;
    const minY = tieMapY - (frameY + frameH - tiePxY) * scaleY;

    return {
        frameX,
        frameY,
        frameW,
        frameH,
        sw: webMercatorToWgs84(minX, minY),
        nw: webMercatorToWgs84(minX, maxY),
        ne: webMercatorToWgs84(maxX, maxY),
        se: webMercatorToWgs84(maxX, minY)
    };
}

/**
 * Attach ISO 32000-2 / Adobe Geospatial PDF viewport metadata to a jsPDF document.
 *
 * @param {object} pdf - jsPDF instance
 * @param {HTMLCanvasElement} canvas - Rendered layout canvas
 * @param {object} [geoReference] - Georeference metadata from renderMapLayoutCanvas
 */
export function attachPdfGeoReference(pdf, canvas, geoReference = canvas?.geoReference) {
    const geo = resolveGeoPdfMetadata(canvas, geoReference);
    if (
        !geo
        || typeof pdf?.internal?.events?.subscribe !== "function"
        || typeof pdf?.internal?.write !== "function"
        || typeof pdf?.internal?.pageSize?.getWidth !== "function"
        || typeof pdf?.internal?.pageSize?.getHeight !== "function"
        || !Number.isFinite(pdf?.internal?.scaleFactor)
    ) {
        return;
    }

    const pageW = pdf.internal.pageSize.getWidth() * pdf.internal.scaleFactor;
    const pageH = pdf.internal.pageSize.getHeight() * pdf.internal.scaleFactor;
    const llx = (geo.frameX / canvas.width) * pageW;
    const urx = ((geo.frameX + geo.frameW) / canvas.width) * pageW;
    const ury = pageH - (geo.frameY / canvas.height) * pageH;
    const lly = pageH - ((geo.frameY + geo.frameH) / canvas.height) * pageH;
    const gpts = [
        geo.sw.lat, geo.sw.lng,
        geo.nw.lat, geo.nw.lng,
        geo.ne.lat, geo.ne.lng,
        geo.se.lat, geo.se.lng
    ].join(" ");

    pdf.internal.events.subscribe("putPage", (info) => {
        if (info?.pageNumber !== 1) return;
        pdf.internal.write(
            `/VP [ << /Type /Viewport /BBox [ ${llx.toFixed(4)} ${lly.toFixed(4)} ${urx.toFixed(4)} ${ury.toFixed(4)} ] /Name (Map) `
            + `/Measure << /Type /Measure /Subtype /GEO /Bounds [ 0 0 0 1 1 1 1 0 ] `
            + `/GPTS [ ${gpts} ] /LPTS [ 0 0 0 1 1 1 1 0 ] `
            + `/GCS << /Type /PROJCS /EPSG 3857 /WKT (${EPSG_3857_WKT}) >> `
            + `/PDU [ /M /SQM /DEG ] >> >> ]`
        );
    });
}

/**
 * Convert a rendered layout canvas to a georeferenced PDF Blob via jsPDF.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {Function} JsPdfConstructor
 * @param {object} [options]
 * @param {string} [options.filename]
 * @param {object} [options.geoReference]
 * @returns {Blob}
 */
export function canvasToPdfBlob(canvas, JsPdfConstructor, { filename = "map.pdf", geoReference = canvas?.geoReference } = {}) {
    const pdf = new JsPdfConstructor({
        orientation: "landscape",
        unit: "mm",
        format: "a4"
    });
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 297, 210);
    attachPdfGeoReference(pdf, canvas, geoReference);
    pdf.setProperties({
        title: filename.replace(/\.pdf$/i, ""),
        subject: "GeoPDF Map Layout Export - Esri Topo Basemap",
        keywords: "GeoPDF, GIS, Map, Esri Topo, Fovea",
        creator: "Fovea Web Map Layout Engine"
    });
    return pdf.output("blob");
}
