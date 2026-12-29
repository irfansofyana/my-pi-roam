// The learned skills plugin's texts people read: the kinds' titles, tick labels, switch rows, the review screen.

import { learnedSkillsPlugin } from "./plugin.ts";

/** The learned skills plugin's texts, by key. */
export const messages = learnedSkillsPlugin.messages({
	en: {
		kindTitle: "Learned skills",
		toolsTitle: "Learned skills tools",
		view: "Skills",
		tickRead: "Read learned skills",
		tickWrite: "Save learned skills",
		tickCurate: "Review learned skills",
		settingsNote:
			"Procedures the agents saved from sessions, in SKILL.md format (frontmatter name and description, then the instructions). Drafts wait here until a person approves or rejects them; only active skills appear in the prompt.",
		pendingHeading: "Pending drafts",
		pendingNone: "No pending drafts.",
		skillsHeading: "Active skills",
		skillsNone: "No learned skills yet.",
		approve: "Approve",
		reject: "Reject",
		remove: "Delete",
		revision: "Revision of an active skill",
		maxActive: "Active skill limit",
		maxActiveNote: "How many learned skills the prompt lists at once for this store.",
		indexLimit: "Index budget",
		indexLimitNote: "Characters the learned skills index may take in the prompt.",
		skills: (count: number) => `${count} ${count === 1 ? "skill" : "skills"}`,
		chars: (count: number) => `${count.toLocaleString("en")} chars`,
		used: (used: number, limit: number) => `${used.toLocaleString("en")} of ${limit.toLocaleString("en")} used.`,
		limitsHeading: "Limits",
		toolsNote:
			"Agents can save procedures as learned skills and read them on demand. New skills and revisions wait for your review unless set otherwise.",
		toolsHidden: "Disabled here: agents here and below get no learned skills tools.",
		approval: "When an agent saves a skill",
		approvalReview: "Draft it for me to review",
		approvalAuto: "Save it directly",
		approvalOff: "Do not let agents save skills",
		switchCreate: "Save new skills",
		switchPatch: "Revise skills",
		switchView: "Read a skill",
		switchList: "List skills",
		switchRemove: "Delete skills",
		manage: "Let agents manage their own tools",
		learnSuggestions: "Skills",
		learnHint: "Teach Pi Roam a skill",
	},
});
