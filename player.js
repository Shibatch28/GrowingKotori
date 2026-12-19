(() => {
  const MSG_KEY = "__growingKotori";
  // Chroma distance (in CbCr space) below which a pixel is fully transparent,
  // and above which it is fully opaque. Between the two it fades smoothly.
  const KEY_RANGE = [0.10, 0.22];
  const DEFAULT_KEY = [0, 0, 1]; // pure blue, used if corner sampling fails

  const video = document.getElementById("video");
  const canvas = document.getElementById("canvas");
  const post = (type, extra = {}) => window.parent.postMessage({ [MSG_KEY]: type, ...extra }, "*");

  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true });
  if (!gl) {
    post("error");
    return;
  }

  const vs = `
    attribute vec2 pos;
    varying vec2 uv;
    void main() {
      uv = (pos + 1.0) * 0.5;
      gl_Position = vec4(pos, 0.0, 1.0);
    }`;
  const fs = `
    precision mediump float;
    varying vec2 uv;
    uniform sampler2D tex;
    uniform vec3 keyColor;
    uniform vec2 range;
    uniform vec2 edge;
    vec2 chroma(vec3 c) {
      return vec2(-0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b,
                   0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b);
    }
    void main() {
      // Replace the noisy outermost pixels of the frame with their inner neighbours.
      vec3 c = texture2D(tex, clamp(uv, edge, 1.0 - edge)).rgb;
      float d = distance(chroma(c), chroma(keyColor));
      float a = smoothstep(range.x, range.y, d);
      // Remove blue spill on the edges.
      float spill = 1.0 - smoothstep(range.y, range.y * 2.0, d);
      c.b = mix(c.b, min(c.b, max(c.r, c.g)), spill);
      gl_FragColor = vec4(c * a, a);
    }`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(prog, "pos");
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const keyLoc = gl.getUniformLocation(prog, "keyColor");
  gl.uniform3fv(keyLoc, DEFAULT_KEY);
  gl.uniform2fv(gl.getUniformLocation(prog, "range"), KEY_RANGE);

  // Pick the background color from the four corners of the first frame.
  function sampleKeyColor() {
    try {
      const w = video.videoWidth, h = video.videoHeight;
      const c2 = document.createElement("canvas");
      c2.width = w;
      c2.height = h;
      const ctx = c2.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(video, 0, 0);
      const pts = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]];
      const sum = [0, 0, 0];
      let n = 0;
      for (const [x, y] of pts) {
        const p = ctx.getImageData(x, y, 1, 1).data;
        // Only trust corners that are actually bluish.
        if (p[2] > p[0] + 30 && p[2] > p[1] + 30) {
          sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2];
          n++;
        }
      }
      if (n > 0) gl.uniform3fv(keyLoc, sum.map((v) => v / n / 255));
    } catch (e) {
      // keep default key
    }
  }

  let sampled = false;
  function render() {
    if (!sampled) {
      sampleKeyColor();
      sampled = true;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function loop() {
    if (video.ended) return;
    render();
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(loop);
    else requestAnimationFrame(loop);
  }

  video.addEventListener("loadedmetadata", () => {
    const w = video.videoWidth, h = video.videoHeight;
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(gl.getUniformLocation(prog, "edge"), 2.5 / w, 2.5 / h);
    post("size", { width: w, height: h });
  });

  video.addEventListener("ended", () => {
    // Keep the last frame on screen.
    render();
    post("ended");
  });
  video.addEventListener("error", () => post("error"));

  async function start() {
    video.muted = true;
    try {
      await video.play();
    } catch (e) {
      post("error");
      return;
    }
    loop();
  }
  start();
})();
