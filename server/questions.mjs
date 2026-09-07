// 本地原创练习，非历年真题。答案仅保存在服务端。
export const topics = [
  '输入输出与运算符',
  '选择结构',
  '循环结构',
  '数组',
  '函数',
];
export const questions = [
  [
    'op1',
    0,
    1,
    '表达式 7 / 2 的结果是多少？（两个操作数均为 int）',
    ['3', '3.5', '4'],
    '3',
    '整数除法舍弃小数部分。',
  ],
  [
    'op2',
    0,
    2,
    'int a=3; a+=2*4; 执行后 a 是多少？',
    ['11', '20', '14'],
    '11',
    '乘法先计算，a 加上 8。',
  ],
  [
    'op3',
    0,
    3,
    'int a=17,b=5; 表达式 a/b + a%b 的值？',
    ['5', '3', '7'],
    '5',
    '17/5 为 3，17%5 为 2。',
  ],
  [
    'if1',
    1,
    1,
    'int x=5; if(x>3) x=8; 执行后 x 是多少？',
    ['8', '5', '3'],
    '8',
    '条件成立，执行赋值。',
  ],
  [
    'if2',
    1,
    2,
    'int x=0,y=2; if(x) y=3; else y=4; y 是多少？',
    ['4', '2', '3'],
    '4',
    'C 语言中 0 为假，进入 else。',
  ],
  [
    'if3',
    1,
    3,
    'int x=2,y=0; switch(x){case 2:y++; case 3:y+=2;break;default:y=9;} y 是多少？',
    ['3', '1', '9'],
    '3',
    'case 2 没有 break，会继续执行 case 3。',
  ],
  [
    'loop1',
    2,
    1,
    'for(int i=0;i<3;i++) 循环体执行几次？',
    ['3', '2', '4'],
    '3',
    'i 依次为 0、1、2。',
  ],
  [
    'loop2',
    2,
    2,
    'int s=0; for(int i=1;i<=4;i++) s+=i; 最终 s 是多少？',
    ['10', '6', '15'],
    '10',
    '累加 1+2+3+4。',
  ],
  [
    'loop3',
    2,
    3,
    'int n=0; for(int i=1;i<=3;i++) for(int j=0;j<i;j++) n++; n 是多少？',
    ['6', '9', '3'],
    '6',
    '内层分别执行 1、2、3 次。',
  ],
  [
    'arr1',
    3,
    1,
    'int a[3]={2,4,6}; a[1] 是多少？',
    ['4', '2', '6'],
    '4',
    '数组从下标 0 开始。',
  ],
  [
    'arr2',
    3,
    2,
    'int a[3]={1,2,3}; a[0]=a[2]; a[1]+=a[0]; a[1] 是多少？',
    ['5', '3', '4'],
    '5',
    'a[0] 先变为 3，a[1] 随后为 2+3。',
  ],
  [
    'arr3',
    3,
    3,
    'int a[4]={1,2,3,4}; for(int i=1;i<4;i++) a[i]+=a[i-1]; a[3] 是多少？',
    ['10', '7', '9'],
    '10',
    '数组依次更新为 1、3、6、10。',
  ],
  [
    'fn1',
    4,
    1,
    'int f(int x){return x+1;} f(3) 的返回值？',
    ['4', '3', '1'],
    '4',
    '实参 3 传给形参 x。',
  ],
  [
    'fn2',
    4,
    2,
    'void f(int x){x=9;} int a=2; f(a); 调用后 a 是多少？',
    ['2', '9', '0'],
    '2',
    '值传递修改的是形参副本。',
  ],
  [
    'fn3',
    4,
    3,
    'int f(int n){if(n<=1)return 1;return n*f(n-1);} f(4) 是多少？',
    ['24', '10', '4'],
    '24',
    '递归计算 4×3×2×1。',
  ],
].map(([id, t, level, text, options, answer, explanation]) => ({
  id,
  topic: topics[t],
  level,
  text,
  options,
  answer,
  explanation,
}));
export function levelFor(rows) {
  let level = 1,
    good = 0,
    bad = 0;
  for (const row of rows) {
    if (row.correct) {
      good++;
      bad = 0;
    } else {
      bad++;
      good = 0;
    }
    if (good >= 3) {
      level = Math.min(3, level + 1);
      good = 0;
    }
    if (bad >= 2) {
      level = Math.max(1, level - 1);
      bad = 0;
    }
  }
  return level;
}
