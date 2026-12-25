// Templates people start a Mermaid diagram from: a flowchart, sequence, class, state, ER, gantt, pie, journey,
// mindmap, timeline, git graph and quadrant chart, each a small Mermaid 12 source.

/** One template: its name and Mermaid source. */
export type Template = { readonly title: string; readonly code: string };

/** The templates the studio offers, in order. */
export const TEMPLATES: readonly Template[] = [
	{
		title: "Flowchart",
		code: `flowchart LR
  A[Start] --> B{Ready?}
  B -->|Yes| C[Go]
  B -->|No| D[Wait]
  D --> B`,
	},
	{
		title: "Sequence diagram",
		code: `sequenceDiagram
  Alice->>Bob: Hello Bob
  Bob-->>Alice: Hi Alice
  Alice->>Bob: How are you?`,
	},
	{
		title: "Class diagram",
		code: `classDiagram
  class Animal {
    +String name
    +eat()
  }
  class Dog
  Animal <|-- Dog`,
	},
	{
		title: "State diagram",
		code: `stateDiagram-v2
  [*] --> Idle
  Idle --> Working: start
  Working --> Done: finish
  Done --> [*]`,
	},
	{
		title: "Entity relationship",
		code: `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  CUSTOMER {
    string name
    string email
  }`,
	},
	{
		title: "Gantt chart",
		code: `gantt
  title Plan
  dateFormat YYYY-MM-DD
  section Build
  Design :a1, 2026-01-01, 3d
  Build  :after a1, 5d`,
	},
	{
		title: "Pie chart",
		code: `pie title Pets
  "Dogs" : 386
  "Cats" : 85
  "Rats" : 15`,
	},
	{
		title: "User journey",
		code: `journey
  title My day
  section Morning
    Wake up: 5: Me
    Coffee: 3: Me
  section Work
    Emails: 2: Me`,
	},
	{
		title: "Mindmap",
		code: `mindmap
  root((Mermaid Studio))
    Draw
    Render
    Share`,
	},
	{
		title: "Timeline",
		code: `timeline
  title History
  2024 : Start
  2025 : Growth
  2026 : Pi Roam`,
	},
	{
		title: "Git graph",
		code: `gitGraph
  commit
  branch develop
  commit
  checkout main
  merge develop`,
	},
	{
		title: "Quadrant chart",
		code: `quadrantChart
  title Reach
  x-axis Low --> High
  y-axis Low --> High
  quadrant-1 Expand
  quadrant-2 Promote
  quadrant-3 Re-evaluate
  quadrant-4 Improve
  Studio: [0.3, 0.6]`,
	},
];
