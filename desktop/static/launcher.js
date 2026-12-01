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
	for (const [name, element] of Object.entries(views)) {
		element.hidden = name !== view;
	}
}

function renderSteps(current) {
	const list = document.getElementById("steps");
	list.replaceChildren();
	const index = LOCAL_STEPS.findIndex(([key]) => key === current);
	LOCAL_STEPS.forEach(([key, label], position) => {
		const item = document.createElement("li");
		item.textContent = label;
		if (key === current) item.classList.add("active");
		else if (position < index) item.classList.add("done");
		list.append(item);
	});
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
		document.getElementById("starting-hint").textContent = remote
			? state.serverUrl ?? ""
			: state.firstLaunch
				? "The first launch prepares the database and can take a minute."
				: "";
		if (!remote) renderSteps(state.step);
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
