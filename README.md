# BlueTile · מעבדת חיישנים

מעבדת חיישנים לערכת STEVAL-BCN002V1B של ST. על המעגל העגול STEVAL-BCN002V1 נמצאים החיישנים ומעבד BlueNRG-2. הלוח STEVAL-BCN002V1D מספק מתח ותכנות דרך USB.

[מפת החיישנים](https://stbcn003v1d.natilab.net/) · [Wiki](https://stbcn003v1d.natilab.net/wiki.html) · [בקר למשחק](https://stbcn003v1d.natilab.net/wiki.html#game) · [מפרט JSON](WEB/public/ble.json)

פתחו את האתר ב־Chrome או Edge עם תמיכה ב־Web Bluetooth. לחצו על **חיבור ללוח** ובחרו **TileLab1**. שימו לב לסימון הכתום של נתוני ההדגמה ולסימון הירוק בחיבור חי. לחצו על כרטיס חיישן להרחבה. **הפעלת מד קול** מוסיפה את עוצמת הקול והשיא. לא נדרש שרת מקומי לקריאות מהאתר הפרוס.

| רכיב | נתונים |
|---|---|
| LSM6DSO | תאוצה ב־g ומהירות סיבוב במעלות לשנייה בכל ציר |
| LIS2MDL | שדה מגנטי ב־µT בשלושה צירים |
| VL53L1X | מרחק במ״מ או חיווי מחוץ לטווח |
| HTS221 | טמפרטורה ב־°C ולחות יחסית באחוזים |
| LPS22HH | לחץ אוויר ב־hPa |
| MP34DT05-A | RMS ושיא ב־dBFS |
| BlueNRG-2 ו־MotionFX | מתח הזנה, כיוון ומנח כקווטרניון |

## מבנה והפעלה

- [FW](FW/README.md) כולל את קוד הקושחה, [קובץ צריבה מלא](FW/release/TileLab1.bin), אמולטור לבדיקות ובדיקת BLE פיזית.
- [WEB](WEB) כולל את המפה, ה־Wiki, [לקוח Web Bluetooth](WEB/src/bluetile.ts) ו[דוגמת ההטיה](WEB/public/tilt.js). כל קובצי האתר נטענים מהאתר עצמו. ההיסטוריה והייצוא נשארים במכשיר המשתמש.
- מפרט החבילות של TileLab1 נמצא ב־[ble.json](WEB/public/ble.json), ב־[Wiki](WEB/public/wiki.html) וב־[protocol.h](FW/protocol.h). לקוח האתר קורא גם את קושחת המפעל BCN-002, שבה מד הקול פועל בנפרד.

מתיקיית המאגר עם Node.js 24 ומעלה ו־Chrome מקומי הריצו את הפקודות הבאות.

```powershell
Set-Location WEB
npm ci --ignore-scripts
npm test
npm run build
npm run test:browser
npm start
```

ברירת המחדל היא [localhost](http://127.0.0.1:5173/). לבדיקת חומרה אוטומטית לאחר הבנייה, סגרו חיבורים אחרים ללוח והריצו מתוך WEB את `node tests/live.mjs` עם TileLab1 יחיד בטווח. הבדיקה משתמשת בפרופיל Chrome זמני, בוחרת את הכרטיס, מפעילה את מד הקול לזמן הבדיקה ובודקת חיבור חוזר מה־Wiki. לבדיקת האתר שעלה הוסיפו לפקודה את כתובת ה־HTTPS המלאה.

## Azure Static Web Apps

[GitHub Actions](.github/workflows/azure-static-web-apps-mango-ground-0fee01103.yml) בודק את הפרוטוקול ואת הממשק ב־Chrome עם חבילות ARM מדומות. הריצה פורסת רק את תוצר הבנייה שנבדק, `WEB/dist`, לאתר הקיים `nati-STEVAL-BCN002V1D`. דחיפה ל־main מפרסמת לאתר הראשי. PR פנימי מקבל תצוגה מקדימה. אין API בענן ואין צריבה אוטומטית ב־CI.

כתובת Azure המקורית היא [mango-ground-0fee01103.3.azurestaticapps.net](https://mango-ground-0fee01103.3.azurestaticapps.net/). מפתח הפריסה נשמר ב־GitHub Actions Secrets.

איור הכרטיס מבוסס על מיקומי הרכיבים ב[דף הנתונים של ST, איור 1](https://www.st.com/resource/en/data_brief/steval-bcn002v1b.pdf#page=2). לפרטי חיבור וחשמל ראו [מדריך UM2501](https://www.st.com/resource/en/user_manual/um2501-how-to-use-the-bluenrgtile-bluetooth-le-enabled-sensor-node-development-kit-stmicroelectronics.pdf).
