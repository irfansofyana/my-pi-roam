// Single icons of Lucide 0.545 (https://lucide.dev, ISC license, see LICENSE.txt), for the parts that the look draws
// itself. The line is thinner than Lucide's: 1.2 px at 16 px, in the color of the text.

import type { ReactNode } from "react";

function lucide(shape: ReactNode) {
	return function LucideIcon() {
		return (
			<svg
				aria-hidden="true"
				fill="none"
				focusable="false"
				height="16"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.8"
				viewBox="0 0 24 24"
				width="16"
			>
				{shape}
			</svg>
		);
	};
}

export const Folder = lucide(
	<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />,
);
export const Laptop = lucide(
	<>
		<path d="M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z" />
		<path d="M20.054 15.987H3.946" />
	</>,
);
export const Server = lucide(
	<>
		<rect height="8" rx="2" width="20" x="2" y="2" />
		<rect height="8" rx="2" width="20" x="2" y="14" />
		<path d="M6 6h.01M6 18h.01" />
	</>,
);
export const GitBranch = lucide(
	<>
		<path d="M6 3v12M18 9a9 9 0 0 1-9 9" />
		<circle cx="18" cy="6" r="3" />
		<circle cx="6" cy="18" r="3" />
	</>,
);
export const PanelLeft = lucide(
	<>
		<rect height="18" rx="2" width="18" x="3" y="3" />
		<path d="M9 3v18" />
	</>,
);
export const Inbox = lucide(
	<>
		<path d="M22 12h-6l-2 3h-4l-2-3H2" />
		<path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
	</>,
);
export const Settings = lucide(
	<>
		<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
		<circle cx="12" cy="12" r="3" />
	</>,
);

/** One, two or three layers: which things the list shows. */
const LAYER =
	"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z";
export const Layers = {
	none: lucide(<path d={LAYER} transform="translate(0 5)" />),
	content: lucide(
		<>
			<path d={LAYER} transform="translate(0 2.5)" />
			<path d="M2 14.5a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9a1 1 0 0 0 .59-.92" />
		</>,
	),
	all: lucide(
		<>
			<path d={LAYER} />
			<path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
			<path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />
		</>,
	),
} as const;
