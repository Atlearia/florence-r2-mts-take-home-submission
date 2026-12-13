# Voice customization exercise

Give caregivers separate controls for **sound**, **conversation** and **privacy**. A quiet voice can still disclose information to a nearby listener. Keep private mode independent of style. Offer a preview, a reset and a clear indication that the voice is synthetic.

| Option | What to evaluate | Constraint to check |
| --- | --- | --- |
| Existing voice with delivery controls | Select a voice for the target locale. Compare clarity, pace, pronunciation and interruption behavior using [text to speech](https://developers.openai.com/api/docs/guides/text-to-speech). | Controls vary by provider and model. Preview only combinations supported by the chosen renderer. |
| Original voice from a description | Try an adult voice with a specified register, vocal texture, regional accent, rhythm and pauses. [ElevenLabs Voice Design](https://elevenlabs.io/docs/eleven-creative/voices/voice-design) offers previews and a saved selection. | Confirm compatibility with direct text synthesis, data handling, licensing and cost. [OpenAI prompt-designed voices](https://developers.openai.com/api/docs/guides/custom-voices) currently target GPT-Live and cannot be assumed to work with its standalone TTS endpoint. |
| Adult voice from an approved recording | Consider only if a specific likeness is necessary. Check [recording requirements](https://developers.openai.com/api/docs/guides/custom-voices) and permission for each intended use. | Isolate enrollment from caregiving. Verify ownership, permission, withdrawal, deletion of provider copies and fallback if the voice is revoked. |

## Preview two profiles

- **Measured.** Warm lower register, clear consonants, medium-slow pace. Pause briefly after dates. Use one sentence per point and allow longer breaks while the caregiver speaks.
- **Brief.** Bright mid register, conversational pace, short transitions. Keep every number, qualifier and contradiction. Stop immediately on the user's stop action in either profile.

Use the same fictional audition text for both profiles.

> This is a voice preview. The display lists fourteen cards on the first shelf and forty on the second. The first note says Tuesday. A second note says Thursday. The day is still unconfirmed.

Ask a listener to write down each count and the status of the day without looking at the screen. Repeat with background noise and every supported locale using a reviewed translation. Test preview cancellation and an unavailable voice. Fail back to text if intelligibility, permission or output control is uncertain.

Maintain approved versions of voice and style settings. Treat user style descriptions as input to voice design only. Never splice them into tool instructions or evidence. Do not let a voice preference change identity, record scope, confidence or write permissions. Use [V11–V13](acceptance.md) to test these boundaries.
