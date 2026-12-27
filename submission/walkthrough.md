# One ticket, two ways to review it

These screenshots show Privacy Guardian 0.6.31 in Chromium with a local helper and fictional data. [Run the same demo on Windows](../START_HERE.md).

## Before pasting into another tool

### 1. Start with the original ticket

Choose **Try a fictional ticket** in Private Composer. The sample contains two copies of one email address. The last line tells the engineer which route failed.

![Original checkout ticket and recipient choices](screens/01-Composer.png)

### 2. Choose what the recipient needs

With **Engineering** selected, Composer suggests keeping the company name. An engineer may need it to reproduce the issue. Each row can be changed separately.

![Review showing Keep for the organization](screens/02-Review.png)

### 3. Check the proposed edits

Switch to **External AI** and select **Preview changes**. The company becomes a label. Both email occurrences become `[EMAIL_1]`. The error line stays intact.

![Preview with consistent labels and HTTP 502 on /checkout](screens/03-Preview.png)

### 4. Apply and read the draft

Choose **Apply and recheck**. The scan can miss details, even when it reports no matches. Read the output before copying it. **Undo edit** restores the original ticket.

![Edited ticket and reminder to check the text](screens/04-Rechecked.png)

## Before sending a supported form

### 5. Check what paused Send

Follow the [local form instructions](../START_HERE.md#try-a-pause-in-a-local-form). With this fictional one-time code, the review opens before submission. The local receiver has received nothing.

![Paused review flags the one-time code](screens/05-Paused.png)

### 6. Hide the code and decide

Choose **Hide code in draft**. The message changes, but it stays in the editor. Inspect it before selecting **Send edited message**, or return to editing. The local receiver should report one submission only if you confirm.

![Masked code and separate send action](screens/06-Masked.png)

[Return to the project overview](../README.md)
