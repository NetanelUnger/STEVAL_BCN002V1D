import type { Sample, Signal } from './protocol.ts'
import type { Icon } from './icons.ts'

export const signals: Record<Signal, [string, string, number]> = {
  acceleration:['תאוצה','g',3], gyroscope:['ג׳יירוסקופ','°/s',2], magnetic:['שדה מגנטי','µT',1],
  temperature:['טמפרטורה','°C',1], humidity:['לחות','%',1], pressure:['לחץ אוויר','hPa',2],
  sound:['עוצמת קול','dBFS',1], distance:['מרחק','mm',0], voltage:['מתח','V',3],
  rotation:['סיבוב','',3], heading:['כיוון','°',1],
}
export type Sensor = {
  id: Icon, name: string, short: string, chip: string, color: string, point: [number, number],
  keys: Signal[], description: string, experiment: string
}
// Coordinates in board.svg. Components 2a–2f in ST DB3697, figure 1.
export const sensors: Sensor[] = [
  {id:'pressure', name:'לחץ אוויר', short:'לחץ', chip:'LPS22HH', color:'#57c2ff', point:[110,295], keys:['pressure'],
    description:'ברומטר מודד את הלחץ שמפעיל האוויר. מיליבר אחד שווה להקטופסקל אחד (hPa). הלחץ יורד ככל שעולים בגובה ומושפע גם ממזג האוויר.',
    experiment:'הרימו את הכרטיס באיטיות לגובה מטר, בלי למתוח את הכבל. השוו את ממוצע המדידות לפני ההרמה ואחריה.'},
  {id:'imu', name:'תאוצה וסיבוב', short:'תנועה', chip:'LSM6DSO', color:'#b59aff', point:[94,386], keys:['acceleration','gyroscope'],
    description:'מד התאוצה כולל את הכבידה. במנוחה, גודל וקטור התאוצה קרוב ל־1 g. הג׳יירוסקופ מודד את מהירות הסיבוב בכל אחד משלושת הצירים במעלות לשנייה.',
    experiment:'הטו את הלוח הצידה והחזיקו אותו כך. התאוצה עוברת מציר לציר, ומהירות הסיבוב חוזרת לכמעט אפס ברגע שעוצרים.'},
  {id:'magnet', name:'שדה מגנטי', short:'מגנטיות', chip:'LIS2MDL', color:'#48dfb1', point:[183,466], keys:['magnetic'],
    description:'מגנטומטר מודד את השדה המגנטי בשלושה צירים במיקרוטסלה. הכיוון המחושב משלב גם תאוצה וג׳יירוסקופ. מתכת ומגנטים בקרבת הלוח משפיעים על התוצאה.',
    experiment:'הניחו את הלוח אופקית וסובבו אותו רבע סיבוב. עקבו אחר השינוי ברכיבי X ו־Y והשוו לכיוון המחושב.'},
  {id:'sound', name:'עוצמת קול', short:'קול', chip:'MP34DT05-A', color:'#f187bc', point:[516,361], keys:['sound'],
    description:'המיקרופון הדיגיטלי מודד שינויים בלחץ האוויר. המפה מציגה עוצמה אפקטיבית ושיא. ככל שהמספר קרוב יותר לאפס, האות חזק יותר. המדידה יחסית לטווח הדיגיטלי ואינה מכוילת ל־dB SPL.',
    experiment:'הפעילו את מד הקול בחיבור חי. מחאו כף במרחק מהכרטיס והשוו את השיא לעוצמה הממוצעת בחדר שקט.'},
  {id:'climate', name:'טמפרטורה ולחות', short:'אקלים', chip:'HTS221', color:'#ffad68', point:[423,528], keys:['temperature','humidity'],
    description:'הרכיב מודד טמפרטורה ולחות יחסית באוויר הסמוך ללוח. לחות יחסית היא היחס בין לחץ אדי המים לבין לחץ האדים ברוויה באותה טמפרטורה. חום המעבד יכול להשפיע על המדידה.',
    experiment:'קרבו כף יד אל החיישן בלי לגעת בו למשך כמה שניות. בדקו איזה משני הערכים משתנה קודם.'},
  {id:'range', name:'מרחק', short:'מרחק', chip:'VL53L1X', color:'#43ddeb', point:[304,468], keys:['distance'],
    description:'חיישן זמן מעוף (ToF) מודד כמה זמן עובר עד שאור תת־אדום חוזר מהעצם שמולו. התוצאה במילימטרים. אור סביבתי חזק או משטח כהה יכולים לקצר את טווח המדידה.',
    experiment:'החזיקו פיסת נייר כ־10 ס״מ מעל החיישן. הרחיקו אותה פי שניים ובדקו אם הקריאה משתנה מכ־100 לכ־200 מ״מ.'},
]

export function example(t: number): Sample {
  const s = Math.sin
  const x = .26*s(1.2*t)+.03*s(3*t), y = .17*s(1.8*t+2)
  const angle = .6+.18*s(.87*t)
  const wave = Math.abs(s(t*1.8)+.23*s(13*t)+.32*s(t*5))
  const sound = -57+wave*14+5*s(35*t)+3*s(19*t)
  return {
    pressure:1012.84+.3*s(.9*t)+.13*s(2.2*t+2)+.065*s(6.8*t)+.03*s(12*t),
    acceleration:{x,y,z:Math.sqrt(1-x*x-y*y)}, gyroscope:{x:5*s(t*2),y:-4*s(2.6*t),z:9*s(.87*t+1.57)},
    magnetic:{x:14+7*s(t*.8)+s(t*5),y:-28+4*s(1.4*t),z:34+1.3*s(t*1.4)},
    distance:Math.round(215+104*s(t*1.24)+19*s(t*3)+6*s(t*4.1)),
    temperature:24.2+.34*s(.68*t)+.1*s(1.53*t), humidity:53.3-1.1*s(.7*t)+.15*s(3.3*t),
    sound,peak:sound+9+3*s(4*t), voltage:3.31, heading:angle*180/Math.PI,
    rotation:{x:0,y:0,z:s(angle/2),w:Math.cos(angle/2)},
  }
}
