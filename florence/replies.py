"""Fixed voice cues and private draft prompts. Neither path edits a record."""

# Only these stock phrases may be played as status messages. Never insert a
# name, a draft detail, a model response or a source passage into a cue.
BRIEF = {
    "screen": "Check the screen.",
    "recipient": "Which address?",
    "message": "What should the message say?",
    "subject": "What subject?",
    "draft": "Check the draft.",
    "preview": "Okay. This is Florence.",
    "answer": "Check the source.",
    "date": "Which date should I check?",
    "topic": "What should I look up?",
    "abstain": "I couldn't verify that.",
    "review": "Qualified review needed.",
    "incomplete": "Some entries may be missing. Check the notes.",
    "conflict": "Possible conflict. Get qualified review.",
}

# Navigation cues name the actual view, never the transcript or a record field.
NAVIGATION = {
    "today": "You're back home.",
    "calendar": "Here's your calendar.",
    "mail": "Here's your inbox.",
    "record": "Here are your records.",
    "notes": "Here are your notes.",
    "tasks": "Here are your tasks.",
    "documents": "Here are your documents.",
    "forms": "Here are your forms.",
    "followups": "Here are your reminders.",
    "profile": "Here's your profile.",
    "circle": "Here's your care circle.",
    "florence": "Here are your shortcuts.",
    "appointment": "Check the appointment details.",
    "ready": "I'm listening. What would you like to do?",
    "help": "Try saying, open my calendar, or show my notes.",
    "again": "Could you say that again?",
    "manual": "Use the button on screen to confirm.",
    "stay": "Finish your draft first.",
    "handoff": "Here's the handoff.",
    "search": "What should I search for?",
}
BRIEF.update(NAVIGATION)


# Keep every specific caution visible. Only the first actionable ambiguity
# becomes a question. A general lack of recognized keywords isn't a request
# for the caregiver to repeat an otherwise complete observation.
_CAUTIONS = {
    "health": "Get qualified review. Check wording, amounts, units and fractions.",
    "quantity": "Check the amount, unit and any fraction.",
    "conflict": "Reports may disagree. Check both.",
    "scope": "Check what the correction, uncertainty or negation applies to.",
    "uncertain": "Keep uncertain details marked as uncertain.",
    "unverified": "Language check unavailable. Review the original.",
    "unsupported": "Use a shorter plain text note.",
}
_FOLLOW_UPS = {
    "multiple_people": ("Which part is about this child?", "Separate each person’s report."),
    "correction": ("Which wording or number is correct?", "Check the correction."),
    "unfinished": ("How does the note end?", "Check the unfinished thought."),
    "command": ("What should the note say?", "Check the request."),
    "question": ("Is this a note or a question?", "Check the question."),
    "time": ("Is the time or date right?", "Check the time or date."),
    "spelling": ("Is the spelling right?", "Check the spelling."),
}


def brief_checks(analysis):
    issues = set(analysis["issues"])
    if "health" in issues:
        issues.discard("quantity")  # Covered by the health check.
    lines = [text for key, text in _CAUTIONS.items() if key in issues]
    question = None
    for key, (prompt, reminder) in _FOLLOW_UPS.items():
        if key in issues:
            if question:
                lines.append(reminder)
            elif key == "spelling":
                # Use the extractor's specific suggestion only on the private screen.
                question = analysis["questions"][analysis["issues"].index(key)]
            else:
                question = prompt
    if "unclear" in issues and not analysis["events"]:
        question = question or "What happened?"
    return lines + ([question] if question else [])
