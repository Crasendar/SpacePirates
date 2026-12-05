"""Basit yerel sunucu. Windows'ta .js dosyalarının doğru MIME türüyle gitmesini garanti eder."""
import http.server
import socketserver
import sys
import os

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".html": "text/html",
        ".css": "text/css",
        ".wasm": "application/wasm",
    }

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return self.extensions_map.get(ext) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # her yenilemede güncel kod
        super().end_headers()


# Çok iş parçacıklı: tarayıcı aynı anda birçok dosya isteyince istekler düşmesin
http.server.ThreadingHTTPServer.allow_reuse_address = True
with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as httpd:
    print(f"SpacePirates: http://localhost:{PORT}")
    httpd.serve_forever()
