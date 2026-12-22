# Changes in 0.2.0

| Reported pain | Local improvement | Verification |
| --- | --- | --- |
| [Cinetic #25 (December 18)](https://github.com/Leonxlnx/cinetic/issues/25): authors want to group Japanese, Chinese and similar text without inserting spaces. | Polytitle already allowed authored cuts. It now keeps unambiguous cuts after edits (including UTF-16 offset changes after an emoji), explains cuts dropped by a rewrite, and refuses to guess in ambiguous repeats. | Unit checks for prefixes, suffixes, replaced letters, combining marks and repeated strings; actual browser edit and exported round trip. |
| [HyperFrames #5885 (October 19)](https://github.com/heygen-com/hyperframes/issues/5885): letter-level splits and missing direction can break Arabic joining or order. | Preview, compact JSON and frame sampler share an explicit display policy. Existing logical segments are preserved as metadata, but consumer-ready `render_units` for Arabic/RTL contains the whole line. | Actual offline browser and local downloaded JSON agree on one intact Arabic run, with original text preserved. |

This release makes no claim to fix an upstream editor, change font coverage or match text pixels between platforms. Browsers still shape native runs with their installed fonts. No actual Remotion video or native export was produced.
