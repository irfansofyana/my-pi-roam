// Templates people start a Mermaid diagram from: a title, a one-line hint and a small Mermaid 12 source for each of
// the most-used diagrams.

/** One template: its name, a short hint and its Mermaid source. */
export type Template = { readonly title: string; readonly hint: string; readonly code: string };

/** The templates the studio offers, in order. */
export const TEMPLATES: readonly Template[] = [
	{
		title: "Flowchart",
		hint: "Boxes and arrows",
		code: `flowchart LR
  A[Start] --> B{Ready?}
  B -->|Yes| C[Go]
  B -->|No| D[Wait]
  D --> B`,
	},
	{
		title: "Colourful flowchart",
		hint: "Per-node colours with classDef",
		code: `flowchart LR
  Plan[Plan] --> Build[Build] --> Check{Tests pass?}
  Check -->|Yes| Ship[Ship]
  Check -->|No| Fix[Fix]
  Fix --> Build
  classDef todo fill:#fff4dd,stroke:#d4a72c,color:#333
  classDef ok fill:#d9f2e6,stroke:#2da44e,color:#1a7f37
  class Plan,Build,Fix,Check todo
  class Ship ok`,
	},
	{
		title: "Sequence diagram",
		hint: "Messages over time",
		code: `sequenceDiagram
  Alice->>Bob: Hello Bob
  Bob-->>Alice: Hi Alice
  Alice->>Bob: How are you?`,
	},
	{
		title: "Class diagram",
		hint: "Classes and their relations",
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
		hint: "States and transitions",
		code: `stateDiagram-v2
  [*] --> Idle
  Idle --> Working: start
  Working --> Done: finish
  Done --> [*]`,
	},
	{
		title: "Entity relationship",
		hint: "Entities and how they relate",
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
		hint: "A project plan",
		code: `gantt
  title Plan
  dateFormat YYYY-MM-DD
  section Build
  Design :a1, 2026-01-01, 3d
  Build  :after a1, 5d`,
	},
	{
		title: "Pie chart",
		hint: "Parts of a whole",
		code: `pie title Pets
  "Dogs" : 386
  "Cats" : 85
  "Rats" : 15`,
	},
	{
		title: "User journey",
		hint: "Steps and how they feel",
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
		hint: "A tree of ideas",
		code: `mindmap
  root((Mermaid Studio))
    Draw
    Render
    Share`,
	},
	{
		title: "Timeline",
		hint: "Events over time",
		code: `timeline
  title History
  2024 : Start
  2025 : Growth
  2026 : Pi Roam`,
	},
	{
		title: "Git graph",
		hint: "Commits and branches",
		code: `gitGraph
  commit
  branch develop
  commit
  checkout main
  merge develop`,
	},
	{
		title: "Quadrant chart",
		hint: "Two axes, four quadrants",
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
