"use strict";

const desktop = window.harnesstDesktop;

const LOCAL_STEPS = [
	["database", "Starting the database"],
	["server", "Starting the server"],
	["interface", "Starting the interface"],
	["session", "Opening your workspace"],
];

const UPDATE_STEPS = [
	["server", "Stopping the server"],
	["database", "Stopping the database"],
	["install", "Installing the update"],
];

const views = {
	choose: document.getElementById("choose"),
	starting: document.getElementById("starting"),
	failed: document.getElementById("failed"),
};

const form = views.choose;
const serverInput = document.getElementById("server-url");
const submitButton = document.getElementById("submit");
let modePicked = false;

function show(view) {
	document.body.dataset.view = view;
	for (const [name, element] of Object.entries(views)) {
		element.hidden = name !== view;
	}
}

function selectedMode() {
	return form.elements.namedItem("mode").value;
}

function setMode(mode) {
	form.elements.namedItem("mode").value = mode;
	syncMode();
}

function syncMode() {
	const remote = selectedMode() === "remote";
	document.getElementById("server").hidden = !remote;
	submitButton.textContent = remote ? "Connect" : "Run locally";
}

function setRemoteError(message) {
	const error = document.getElementById("remote-error");
	error.textContent = message ?? "";
	error.hidden = !message;
}

function setBusy(busy) {
	for (const control of form.querySelectorAll("button, input")) control.disabled = busy;
}

function setStepLabel(text) {
	const label = document.getElementById("step-label");
	if (label.textContent === text) return;
	label.textContent = text;
	label.classList.remove("enter");
	// Reflow so the entrance animation restarts on every new label.
	void label.offsetWidth;
	label.classList.add("enter");
}

function renderSteps(steps, current) {
	const list = document.getElementById("steps");
	const index = steps.findIndex(([key]) => key === current);
	if (list.dataset.steps !== steps.map(([key]) => key).join()) {
		list.dataset.steps = steps.map(([key]) => key).join();
		list.style.setProperty("--count", String(steps.length));
		list.replaceChildren(
			...steps.map((_, position) => {
				const item = document.createElement("li");
				item.style.setProperty("--i", String(position));
				return item;
			}),
		);
	}
	steps.forEach((_, position) => {
		const item = list.children[position];
		item.classList.toggle("active", position === index);
		item.classList.toggle("done", position < index);
	});
	setStepLabel(steps[index]?.[1] ?? "");
}

function updateHint(update) {
	if (!update) return "";
	return update.installed
		? `Updated to Harnesst ${update.version}.`
		: `Harnesst ${update.version} could not be installed. It will be offered again.`;
}

function render(state) {
	if (state.view === "choose") {
		show("choose");
		if (state.serverUrl && !serverInput.value) serverInput.value = state.serverUrl;
		if (!modePicked && state.serverUrl) setMode("remote");
		if (state.error) setMode("remote");
		setRemoteError(state.error);
		setBusy(false);
		return;
	}
	if (state.view === "starting") {
		show("starting");
		const remote = state.step === "remote";
		document.getElementById("starting-title").textContent = remote
			? "Connecting to your server"
			: "Starting Harnesst";
		document.getElementById("steps").hidden = remote;
		document.getElementById("starting-hint").textContent =
			updateHint(state.update) ||
			(!remote && state.firstLaunch
				? "The first launch prepares the database and can take a minute."
				: "");
		if (remote) setStepLabel(state.serverUrl ?? "");
		else renderSteps(LOCAL_STEPS, state.step);
		return;
	}
	if (state.view === "updating") {
		show("starting");
		document.getElementById("starting-title").textContent = `Updating to Harnesst ${state.version}`;
		document.getElementById("steps").hidden = !state.local;
		document.getElementById("starting-hint").textContent = state.reopens
			? "Harnesst closes, installs the update and reopens by itself in a minute or two."
			: "The update is still being installed. Open Harnesst again in a few minutes.";
		if (state.local) renderSteps(UPDATE_STEPS, state.step);
		else setStepLabel(UPDATE_STEPS[2][1]);
		return;
	}
	show("failed");
	document.getElementById("failed-message").textContent = state.message;
	document.getElementById("show-logs").hidden = state.mode !== "local";
}

form.addEventListener("change", (event) => {
	if (event.target.name !== "mode") return;
	modePicked = true;
	setRemoteError(null);
	syncMode();
	if (selectedMode() === "remote") serverInput.focus();
});

form.addEventListener("submit", (event) => {
	event.preventDefault();
	if (selectedMode() === "local") {
		setBusy(true);
		void desktop.chooseLocal();
		return;
	}
	if (!serverInput.value.trim()) {
		setRemoteError("Enter the address of your Harnesst server.");
		serverInput.focus();
		return;
	}
	setBusy(true);
	void desktop.chooseRemote(serverInput.value).then((result) => {
		if (result?.error) render({ view: "choose", error: result.error });
	});
});

document.getElementById("retry").addEventListener("click", () => {
	void desktop.retry();
});
document.getElementById("show-logs").addEventListener("click", () => {
	void desktop.showLogs();
});
document.getElementById("change-mode").addEventListener("click", () => {
	void desktop.changeMode();
});

/* Side panel: the sign-in page's wave field (web/src/components/auth/auth-art.tsx). */

const WAVE_WIDTH = 1200;
const WAVE_HEIGHT = 800;
const WAVE_STEP = 12;
const WAVE_LINES = 40;

function wavePath(index, layer) {
	const t = index / (WAVE_LINES - 1);
	const envelope = Math.sin(Math.PI * t);
	const baseY = WAVE_HEIGHT / 2 + layer.offsetY + (t - 0.5) * layer.spread;
	const amplitude = layer.amplitude * (0.35 + 0.65 * envelope);
	const [long, short] = layer.wavelengths;
	const phase = index * layer.twist;
	let d = "";
	for (let x = 0; x <= WAVE_WIDTH * 2; x += WAVE_STEP) {
		const y =
			baseY +
			amplitude * Math.sin((2 * Math.PI * x) / long + phase) +
			amplitude * 0.35 * Math.sin((2 * Math.PI * x) / short - phase * 1.6);
		d += `${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)}`;
	}
	return d;
}

function waveLayer(layer, { duration, reverse, strokeWidth, stroke }) {
	const svgNs = "http://www.w3.org/2000/svg";
	const group = document.createElementNS(svgNs, "g");
	group.classList.add("wave");
	group.style.setProperty("--duration", duration);
	if (reverse) group.style.animationDirection = "reverse";
	group.setAttribute("stroke-width", strokeWidth);
	for (let index = 0; index < WAVE_LINES; index++) {
		const path = document.createElementNS(svgNs, "path");
		path.setAttribute("d", wavePath(index, layer));
		const [color, opacity] = stroke(index);
		path.setAttribute("stroke", color);
		path.setAttribute("stroke-opacity", opacity);
		group.append(path);
	}
	return group;
}

document.getElementById("waves").append(
	waveLayer(
		{ wavelengths: [600, 300], amplitude: 60, twist: -0.07, spread: 860, offsetY: 30 },
		{ duration: "90s", reverse: true, strokeWidth: "1", stroke: () => ["currentColor", "0.07"] },
	),
	waveLayer(
		{ wavelengths: [1200, 400], amplitude: 90, twist: 0.1, spread: 720, offsetY: -10 },
		{
			duration: "60s",
			reverse: false,
			strokeWidth: "1.25",
			stroke: (index) => (index % 6 === 3 ? ["url(#spectrum)", "0.85"] : ["currentColor", "0.12"]),
		},
	),
);

syncMode();
desktop.onState(render);
void desktop.getState().then(render);
