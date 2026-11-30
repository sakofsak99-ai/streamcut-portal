// Set this to the public HTTPS origin of your Worker, without a trailing slash.
globalThis.STREAMCUT_API_ORIGIN = location.hostname === "localhost"
    ? "http://localhost:8787"
    : "https://api.rich-flow.online";
