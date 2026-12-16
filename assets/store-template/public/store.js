// Small extras. Every page still works if this file doesn't load.
const naira = (kobo) =>
	`₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0 })}`;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// The red number on the cart. It comes from the cart cookie, so it's right even after the Back button.
const cart = document.querySelector("#cart");
const news = document.querySelector("#news");
const badge = cart?.querySelector("b");
function showCart() {
	const saved = /(?:^|; )cart=([\d.-]*)/.exec(document.cookie)?.[1] ?? "";
	const items = [...saved.matchAll(/\.(\d+)/g)].reduce((sum, [, qty]) => sum + Number(qty), 0);
	badge.textContent = items;
	badge.hidden = items === 0;
	const label = items ? `Cart, ${items} ${items === 1 ? "item" : "items"}` : "Cart";
	cart.setAttribute("aria-label", label);
	return label;
}
if (cart) window.addEventListener("pageshow", showCart);

// One at a time, so two quick taps can't overwrite each other.
let last = Promise.resolve();
function post(form, redirect) {
	const body = new FormData(form);
	last = last
		.catch(() => {})
		.then(() => fetch(form.getAttribute("action"), { method: "POST", body, redirect }));
	return last;
}

function flyToCart(image) {
	const from = image.getBoundingClientRect();
	const to = cart.getBoundingClientRect();
	if (from.bottom < 0) return;
	const copy = image.cloneNode();
	copy.alt = "";
	copy.className = "flying";
	for (const side of ["left", "top", "width", "height"]) copy.style[side] = `${from[side]}px`;
	document.body.append(copy);
	const x = to.left + to.width / 2 - from.left - from.width / 2;
	const y = to.top + to.height / 2 - from.top - from.height / 2;
	const end = `translate(${x}px, ${y}px) scale(${24 / from.width})`;
	copy
		.animate([{ opacity: 0.9 }, { opacity: 0.9, offset: 0.7 }, { opacity: 0, transform: end }], {
			duration: 600,
			easing: "cubic-bezier(0.5, 0, 0.2, 1)",
		})
		.finished.finally(() => copy.remove());
}

// Add to cart without leaving the page.
async function add(form, button) {
	const image = form.closest(".card, .product").querySelector(".photo:not([hidden]) img");
	if (image && !calm.matches) flyToCart(image);
	button.disabled = true;
	try {
		// The store answers a good request by sending the browser to the cart. Stay here instead.
		if ((await post(form, "manual")).type !== "opaqueredirect") throw new Error("Not added");
	} catch {
		form.submit(); // Shows the page that explains what went wrong.
		return;
	}
	news.textContent = `Added. ${showCart()}`;
	if (!calm.matches)
		badge.animate([{ transform: "scale(1.6)" }, { transform: "none" }], {
			duration: 400,
			easing: "cubic-bezier(0.16, 1, 0.3, 1)",
		});
	button.disabled = false;
	button.textContent = "Added";
	clearTimeout(button.timer);
	button.timer = setTimeout(() => (button.textContent = "Add to cart"), 1500);
}

// Cart page: save a new quantity and refresh the totals.
async function save(form) {
	clearTimeout(form.timer);
	if (!form.reportValidity()) return;
	const main = document.querySelector("main");
	main.ariaBusy = "true";
	try {
		const answer = await post(form, "follow");
		if (!answer.ok) throw new Error("Not saved");
		const page = new DOMParser().parseFromString(await answer.text(), "text/html");
		const fresh = page.querySelector("main");
		const focused = document.activeElement.id;
		addSteps(fresh);
		main.replaceWith(fresh);
		fresh.tabIndex = -1;
		(document.getElementById(focused) ?? fresh).focus();
		news.textContent = `Saved. ${showCart()}`;
	} catch {
		form.submit();
	}
}

// Minus and plus buttons beside each quantity.
function addSteps(root) {
	for (const input of root.querySelectorAll('.buy input[name="qty"], .cart input[type="number"]')) {
		const step = (text, label, change) => {
			const button = document.createElement("button");
			button.type = "button";
			button.id = `${input.id}-${change}`;
			button.textContent = text;
			button.setAttribute("aria-label", label);
			button.addEventListener("click", () => {
				input[change]();
				input.dispatchEvent(new Event("change", { bubbles: true }));
			});
			return button;
		};
		const box = document.createElement("span");
		box.className = "steps";
		input.replaceWith(box);
		box.append(step("−", "One less", "stepDown"), input, step("+", "One more", "stepUp"));
	}
}
addSteps(document);

document.addEventListener("submit", (event) => {
	const form = event.target;
	const action = form.getAttribute("action");
	if (action !== "/cart/add" && action !== "/cart/set") return;
	event.preventDefault();
	if (action === "/cart/add")
		void add(form, event.submitter ?? form.querySelector("button:not([type])"));
	else void save(form);
});
document.addEventListener("change", ({ target }) => {
	const { form } = target;
	if (!form) return;
	if (form.matches(".filter")) form.requestSubmit();
	if (form.getAttribute("action") === "/cart/set") {
		document.querySelector("main").ariaBusy = "true"; // Holds the Continue button until it's saved.
		clearTimeout(form.timer);
		form.timer = setTimeout(save, 350, form);
	}
	// Product page: show the price of the chosen option.
	const price = target.closest(".option")?.querySelector("b");
	if (price) {
		document.querySelector(".price.big").textContent = price.textContent;
		showOption();
	}
});

// Product page: put the chosen option's photos first, and hide photos of the other options.
const gallery = document.querySelector(".photos");
function showOption() {
	const chosen = document.querySelector(".option :checked")?.value;
	if (!gallery || !chosen) return;
	const photos = [...gallery.children];
	const own = photos.filter((photo) => photo.dataset.option === chosen);
	for (const photo of photos) photo.hidden = Boolean(photo.dataset.option) && !own.includes(photo);
	gallery.prepend(...own);
	if (photos.every((photo) => photo.hidden)) photos[0].hidden = false;
	gallery.scrollLeft = 0;
}
// Also runs when the customer comes back with the browser's Back button.
window.addEventListener("pageshow", showOption);

// The search icon opens the shop page with the cursor already in the search box.
const findNow = () => location.hash === "#q" && document.querySelector("#q")?.focus();
window.addEventListener("hashchange", findNow);
findNow();

// Checkout: show the fee and total as soon as an area is chosen.
const checkout = document.querySelector("form.checkout");
if (checkout) {
	const zone = checkout.elements.zone;
	const address = checkout.querySelector("[data-address]");
	const update = () => {
		const { fee, pickup } = zone.selectedOptions[0].dataset;
		const total = Number(checkout.dataset.items) + Number(fee ?? 0);
		checkout.elements.expected.value = total;
		checkout.querySelector("[data-delivery]").textContent =
			fee === undefined ? "Choose your area" : Number(fee) ? naira(fee) : "Free";
		for (const place of checkout.querySelectorAll("[data-total]")) place.textContent = naira(total);
		address.hidden = pickup === "1";
		for (const input of address.querySelectorAll("input"))
			input.required = fee !== undefined && pickup !== "1";
	};
	zone.addEventListener("change", update);
	// Also runs when the customer comes back with the browser's Back button.
	window.addEventListener("pageshow", update);
	update();
}

// Owner: shrink a phone photo before sending it, so pages stay light and uploads are quick.
const photo = document.querySelector("#photo");
if (photo) {
	photo.form.addEventListener("submit", async (event) => {
		event.preventDefault();
		const button = photo.form.querySelector("button");
		button.disabled = true;
		button.textContent = "Adding photo...";
		try {
			const image = await createImageBitmap(photo.files[0]);
			const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
			const canvas = document.createElement("canvas");
			canvas.width = Math.round(image.width * scale);
			canvas.height = Math.round(image.height * scale);
			const paint = canvas.getContext("2d");
			paint.fillStyle = "#fff";
			paint.fillRect(0, 0, canvas.width, canvas.height);
			paint.drawImage(image, 0, 0, canvas.width, canvas.height);
			const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
			const files = new DataTransfer();
			files.items.add(new File([blob], "photo.jpg", { type: "image/jpeg" }));
			photo.files = files.files;
		} catch {
			// The browser can't read this type. Send it as it is, and the server will explain.
		}
		photo.form.submit();
	});
}
