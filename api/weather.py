#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Vercel Python Serverless Function: GET /api/weather?city=上海&lat=31.2304&lon=121.4737
由 Vercel 云端代理请求 Open-Meteo 实时天气，确保国内 4G/5G 手机直连秒开、不超时。
"""

import json
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler


def _fetch_json(url: str, timeout: int = 8):
    req = urllib.request.Request(url, headers={"User-Agent": "InvoiceWebApp/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


class handler(BaseHTTPRequestHandler):
    def _send(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            city = (qs.get("city") or [""])[0].strip()
            lat_s = (qs.get("lat") or [""])[0].strip()
            lon_s = (qs.get("lon") or [""])[0].strip()

            lat = float(lat_s) if lat_s else None
            lon = float(lon_s) if lon_s else None

            if (lat is None or lon is None) and city:
                geo_url = (
                    "https://geocoding-api.open-meteo.com/v1/search?name="
                    + urllib.parse.quote(city)
                    + "&count=1&language=zh&format=json"
                )
                geo = _fetch_json(geo_url)
                hits = geo.get("results") or []
                if hits:
                    lat = hits[0].get("latitude")
                    lon = hits[0].get("longitude")

            if lat is None or lon is None:
                self._send({"ok": False, "error": "missing coordinates"}, 400)
                return

            w_url = (
                f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
                "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day"
                "&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto"
            )
            w = _fetch_json(w_url)
            self._send({"ok": True, "current": w.get("current"), "daily": w.get("daily")})
        except Exception as exc:
            self._send({"ok": False, "error": str(exc)}, 502)
