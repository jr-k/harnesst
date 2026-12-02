"use strict";

const desktop = window.harnesstDesktop;

const LOCAL_STEPS = [
	["database", "Starting the database"],
	["server", "Starting the server"],
	["interface", "Starting the interface"],
	["session", "Opening your workspace"],
];

const views = {
	choose: document.getElementById("choose"),
	starting: document.getElementById("starting"),
	failed: document.getElementById("failed"),
};

function show(view) {
	document.body.dataset.view = view;
	for (const [name, element] of Object.entries(views)) {
		element.hidden = name !== view;
	}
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

function renderSteps(current) {
	const list = document.getElementById("steps");
	const index = LOCAL_STEPS.findIndex(([key]) => key === current);
	if (list.children.length !== LOCAL_STEPS.length) {
		list.style.setProperty("--count", String(LOCAL_STEPS.length));
		list.replaceChildren(
			...LOCAL_STEPS.map((_, position) => {
				const item = document.createElement("li");
				item.style.setProperty("--i", String(position));
				return item;
			}),
		);
	}
	LOCAL_STEPS.forEach((_, position) => {
		const item = list.children[position];
		item.classList.toggle("active", position === index);
		item.classList.toggle("done", position < index);
	});
	setStepLabel(LOCAL_STEPS[index]?.[1] ?? "");
}

function render(state) {
	if (state.view === "choose") {
		show("choose");
		const input = document.getElementById("server-url");
		if (state.serverUrl && !input.value) input.value = state.serverUrl;
		const error = document.getElementById("remote-error");
		error.textContent = state.error ?? "";
		error.hidden = !state.error;
		for (const button of views.choose.querySelectorAll("button")) button.disabled = false;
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
			!remote && state.firstLaunch
				? "The first launch prepares the database and can take a minute."
				: "";
		if (remote) setStepLabel(state.serverUrl ?? "");
		else renderSteps(state.step);
		return;
	}
	show("failed");
	document.getElementById("failed-message").textContent = state.message;
	document.getElementById("show-logs").hidden = state.mode !== "local";
}

document.getElementById("choose-local").addEventListener("click", () => {
	for (const button of views.choose.querySelectorAll("button")) button.disabled = true;
	void desktop.chooseLocal();
});

document.getElementById("remote-form").addEventListener("submit", (event) => {
	event.preventDefault();
	const url = document.getElementById("server-url").value;
	void desktop.chooseRemote(url).then((result) => {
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

desktop.onState(render);
void desktop.getState().then(render);
