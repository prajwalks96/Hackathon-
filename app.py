import os
import sys
from flask import Flask, render_template

app = Flask(__name__)


@app.route("/")
def home():
    """Serve the client-side playground. No sensor data is ever sent to the server."""
    return render_template("index.html")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    use_ssl = "--ssl" in sys.argv
    host = "0.0.0.0" if use_ssl or "--public" in sys.argv else "127.0.0.1"
    ssl_ctx = "adhoc" if use_ssl else None
    app.run(host=host, port=port, debug=True, ssl_context=ssl_ctx)
