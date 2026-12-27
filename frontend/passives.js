// Hero id: name, school, rounds of activation. Repeated rounds mean multiple points.
const heroTraits={
  6:['Каменная кожа','guard','111'],
  77:['Солнечный выпад','rush','22'],
  88:['Сглаз','hex','24'],
  15:['Удар крюком','rush','11'],
  72:['Размах','rush','13'],
  16:['Кошачья поступь','guard','123'],
  81:['Звёздный след','rush','14'],
  78:['Призрачный долг','hex','33'],
  64:['Кровотечение','hex','23'],
  11:['Гравитационный купол','guard','222'],
  76:['Могильный холод','hex','34'],
  17:['Меткий выстрел','rush','33'],
  13:['Фиксация','hex','25'],
  14:['Быстрый выстрел','rush','12'],
  1:['Ожог','hex','234'],
  20:['Каменная лоза','guard','112'],
  12:['Ледяное очищение','guard','113'],
  4:['Проклятие','hex','44'],
  31:['Сбить темп','hex','',19],
  8:['Укрепление','guard','122'],
  63:['Укус','hex','22'],
  52:['Песчаная метка','hex','35'],
  18:['Зарыться','guard','333'],
  87:['Перевязка','guard','223'],
  67:['Живая страница','guard','114'],
  10:['Сдвиг времени','hex','',21],
  50:['В чемодан','guard','134'],
  84:['Крысиная лихорадка','hex','245'],
  79:['Дрёма','hex','45'],
  2:['Разряд','rush','24'],
  19:['Рваная рана','hex','235'],
  80:['Звериный рывок','rush','23'],
  60:['Зеркальная завеса','guard','124'],
  85:['Приговор','rush','44'],
  69:['Закрытая дверь','guard','133'],
  65:['Охота','rush','34'],
  66:['Живучесть','guard','234'],
  3:['Прицел','rush','15'],
  86:['Шипы','hex','345'],
  35:['Гелевая броня','guard','144'],
  58:['Змеиный бросок','rush','25'],
  25:['Оцепление','guard','233'],
  7:['Счастливая карта','rush','35'],
  27:['Последний разрез','rush','45']
};
export function passiveInfo(id){
  const [name,type,turns,speed]=heroTraits[id];
  const school={rush:'Напор',guard:'Защита',hex:'Ослабление'}[type];
  const schedule=[...new Set(turns)].map(n=>{
    const amount=turns.split(n).length-1;
    return n+'-й удар'+(type==='guard'?' врага':'')+' '+(type==='guard'?'−':'+')+amount;
  });
  const effect=speed?'С '+(id===31?2:4)+'-го раунда снижает шанс врага ходить первым на '+speed+' п. п.':
    (type==='guard'?'Блок урона':type==='hex'?'Метка с первого удара. Доп. урон':'Бонус к урону')+' · '+schedule.join(', ')+'.';
  return {name,school,effect};
}
const counters={rush:'guard',guard:'hex',hex:'rush'};
const profiles=Object.fromEntries(Object.entries(heroTraits).map(([id,[name,type,turns,speed]])=>
  [id,{name,type,speed,from:Number(id)===31?2:4,
    values:Array.from({length:12},(_,i)=>turns.split(String(i)).length-1)}]));
function duelEffects(heroes,random){
  const pair=heroes.map(id=>profiles[id]);
  return pair.map((t,i)=>counters[pair[1-i].type]===t.type&&random()<0.38?null:t);
}
