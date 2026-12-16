// The business details Claude fills in for each store. Anything still marked
// TO CONFIRM blocks `npm run deploy:live`. The web address is set in cloudflare.config.ts.
export const store = {
	name: "Sample Store",
	tagline: "TO CONFIRM: what you sell, in a few words",
	intro: "TO CONFIRM: a sentence on the main things you sell, and how customers get them.",
	// The store's line in Google results: what you sell, and where you sell it.
	searchTitle: "TO CONFIRM: such as Ankara and lace fabrics in Nigeria",
	// "paystack" = cart and online payment. "whatsapp" = customers send the cart on WhatsApp.
	checkout: "paystack" as "paystack" | "whatsapp",
	whatsapp: "2348000000000", // TO CONFIRM: digits only, starting with 234
	phone: "TO CONFIRM",
	email: "TO CONFIRM",
	address: "TO CONFIRM",
	city: "TO CONFIRM",
	sellsTo: "TO CONFIRM", // where you deliver, for Google. One city, or Nigeria
	hours: "TO CONFIRM",
	cacNumber: "", // shown only when the owner gives one
	reasons: ["TO CONFIRM: a true reason to trust this business"], // [] leaves this part out
	// Photos for the home page, saved in public/images. Leave one empty until there is a real photo.
	// references/design.md in the skill has the sizes.
	photos: {
		hero: "", // such as "/images/hero.webp"
		heroSmall: "", // the same photo cut for phones
		heroAlt: "", // what it shows, for people who can't see it
		share: "", // a .jpg, shown when the store's link is shared on WhatsApp
	},

	// The owner's login. Set up Cloudflare Access on /owner, then copy these from it.
	// Until both are filled in, nobody can open the owner's pages online.
	accessTeam: "", // such as "mystore" from mystore.cloudflareaccess.com
	accessAud: [] as string[], // one for the live store, one for staging

	// Where order alerts go. They also need EMAIL_FROM in cloudflare.config.ts.
	ownerEmail: "",
	emailCustomers: false, // needs the Workers Paid plan

	policies: {
		returns:
			"TO CONFIRM: what can be returned, for how long, who pays for delivery, and how refunds work.",
		privacy:
			"TO CONFIRM: what customer details are collected, why, who receives them, how long they are kept, and how to ask for them to be deleted.",
	},
};
