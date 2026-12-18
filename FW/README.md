# TileLab1 · BlueNRG-2

הקושחה מיועדת לכרטיס העגול **STEVAL-BCN002V1** על המתאם **STEVAL-BCN002V1D**. היא נבנתה ל־BlueNRG-2. אין לצרוב אותה למיקרו־בקר STM32 של המתאם.

## קבצים מוכנים לצריבה

- [TileLab1.bin](release/TileLab1.bin) בגודל 102,812 בתים, כולל Reset Manager של ST. SHA-256 של ה־BIN הוא `b20425021f486e519e0fdf1f34e19e6fb8a1a38684af6e8a2b052f48f0d75828`.
- [TileLab1.hex](release/TileLab1.hex) הוא אותו תוכן בפורמט Intel HEX. קובץ הבנייה בודק את הווקטורים, את תג היישום ואת שחזור ה־BIN מה־HEX.
- מנהל האתחול מתחיל ב־`0x10040000` והיישום ב־`0x10040800`. ששת הקילו־בתים העליונים שמורים ל־NVM. קובץ `build/app.bin` הוא יישום חלקי. אין שירות OTA במהדורה זו.

## צריבה דרך המתאם

לפני הזנת USB הוציאו את סוללת המטבע, חברו את הלוח למתאם וקבעו את SW2 ו־SW3 למצב 2–3 לפי [מדריך ST, סעיף 3.1](https://www.st.com/resource/en/user_manual/um2501-how-to-use-the-bluenrgtile-bluetooth-le-enabled-sensor-node-development-kit-stmicroelectronics.pdf#page=23). חברו USB עם כבל נתונים תקין. ב־Windows חפשו כונן בשם `BCN002V1`. השיטה נבדקה עם `USB_TO_SERIAL_V1.8`.

פקודות PowerShell מתיקיית המאגר. הפקודה הראשונה רק מזהה את ההתקן ובודקת את מבנה הקובץ. השנייה **מחליפה את הקושחה**. השאירו את המתח מחובר עד פרסום TileLab1.

```powershell
./FW/flash.ps1
./FW/flash.ps1 -Program
```

לשימוש בבנייה חדשה הוסיפו `-Image FW/build/sensorlab.bin`. אפשר לבחור אות כונן באמצעות `-DriveLetter F`. אם אין כונן מתאים השתמשו ב־[RF-Flasher](https://www.st.com/en/embedded-software/stsw-bnrgflasher.html) במצב UART עם ה־HEX המלא. נורית כחולה מסמנת פרסום BLE, ירוקה חיבור ואדומה קבועה כשל בהקמת השירות. כונן המתאם אינו משמש לקריאה חוזרת של ה־Flash. האימות הפיזי לאחר ההעברה מתבצע ב־BLE.

## בדיקה על הלוח

```powershell
py -m pip install -r FW/requirements.txt
py FW/verify_tile.py --sound
```

סגרו תחילה חיבור בדפדפן או בטלפון. הבדיקה קוראת את כל 11 המאפיינים, מאמתת Read ו־Notify ומנוי עצמאי לכל אחד, ואז מקבלת זמני דגימה מתקדמים במקביל. המתג `--sound` מוסיף בדיקת עוצמת קול מספרית וביטול המנוי. אפשר לתת `--address` כאשר יש כמה לוחות בטווח. במתח USB יציב שינוי מעל 200 מיליוולט במהלך הבדיקה ייחשב לשגיאה. מרחק מחוץ לטווח הוא מצב חוקי. לאימות מרחק מספרי הציבו עצם בהיר מול החלון האופטי.

## בנייה חוזרת ב־Windows

נבדק עם Python 3.14, קומפיילר GNU Arm של STM32CubeIDE 2.2.0 בגרסה 14.3.1 ו־STSW-BLUETILE-DK 1.3.0. אפשר להגדיר `ARM_GCC` לנתיב המלא של arm-none-eabi-gcc עם newlib-nano. כברירת מחדל הקומפיילר נבחר מה־PATH או מהתקנות STM32CubeIDE תחת C:/ST.

אם ערכת ST כבר מותקנת, הגדירו `BLUETILE_SDK` לתיקייה הכוללת Library, Project ו־Firmware. לחלופין, [prepare_sdk.py](prepare_sdk.py) מכין עותק מקומי תחת `FW/.local/sdk` מ[גרסת מראה קבועה](https://github.com/bubenicek/STSW-BLUETILE-DK-1.3.0/tree/1a5540e45b08fd37d98be4025f591f20fa691bc1). ההורדה אופציונלית. לשימוש בעותק Git קיים החליפו את `--download` ב־`--repo PATH`. ספריות ST במקור ובתוצר כפופות לרישוי שלהן ומיועדות לחומרת ST. תנאי ה־SDK זמינים גם בתיקייה המקומית ב־`Docs/license.txt`.

```powershell
py FW/prepare_sdk.py --download
py FW/build.py
py FW/emulate.py
Get-FileHash FW/build/sensorlab.bin, FW/release/TileLab1.bin
```

התוצרים נוצרים תחת `FW/build`. הבנייה אינה מתקשרת עם הלוח. היא מגבילה זמני המתנה ב־I²C ובחיישן המרחק בעותקים זמניים, ומסמנת כניסת Thumb באסמבלי עבור המקשר. בדיקת ה־ARM מריצה את הקוד מה־ELF עם התקנים מדומים ומשווה את 11 החבילות ל[וקטורי הבדיקה של לקוח הווב](../WEB/tests/tilelab1.json).

## מבנה הנתונים

[main.c](main.c) מאתחל את החיישנים ומטפל במחסנית הרדיו, בדגימות ובהתראות. [protocol.h](protocol.h) מגדיר את הסדר והאורכים. [מפרט JSON](../WEB/public/ble.json) ו[עמוד ה־Wiki](../WEB/public/wiki.html) מפרטים את כל ה־UUID והשדות. התכנון מיועד ללימוד בהזנת USB, עם חיבור יחיד ללא אימות. יש להשתמש בסביבה מתאימה. מד הקול עובד רק בזמן מנוי למאפיין שלו. הממיר דוגם מתח בין חלונות קול, מדלג על שבע המרות ראשונות לאחר החלפת מקור ומחשב ממוצע של ארבע נוספות. לא מועבר זרם שמע גולמי.

בדיקת התקשורת אינה כיול מעבדתי. הכיוון מושפע מהפרעות מגנטיות, הטמפרטורה מחימום עצמי ומדידת הקול מוצגת ב־dBFS.
