/* Danbooru 中英标签超市、远程同人角色/作品库、结构化视觉角色/共享衣柜规范化与内置常用模板。
 * 零外部依赖，行首 export，供构建期内联与 Node 离线单测共用。
 * 数据来源（MIT License）：amenorira/danbooru-tags-data-zh（按需远程拉取 + IndexedDB 离线缓存 + ETag 更新）。 */

export var BUILTIN_CATALOG_REV = 2;

export var VISUAL_TRAIT_FIELDS = [
  { key: 'gender', label: '性别与人数', category: 'gender' },
  { key: 'age', label: '年龄气质', category: 'age' },
  { key: 'body', label: '体型与肤色', category: 'body' },
  { key: 'hairColor', label: '发色', category: 'hairColor' },
  { key: 'hairStyle', label: '发型与刘海', category: 'hairStyle' },
  { key: 'eyes', label: '瞳色与眼型', category: 'eyes' },
  { key: 'face', label: '面部特征', category: 'face' },
  { key: 'species', label: '种族与耳尾', category: 'species' },
  { key: 'accessories', label: '固定配饰', category: 'accessories' },
  { key: 'extra', label: '其他外貌', category: 'body' }
];

export var OUTFIT_PART_FIELDS = [
  { key: 'top', label: '上衣', category: 'top' },
  { key: 'bottom', label: '下装与裙装', category: 'bottom' },
  { key: 'dress', label: '连衣裙与套装', category: 'dress' },
  { key: 'outer', label: '外套', category: 'outer' },
  { key: 'legwear', label: '袜类', category: 'legwear' },
  { key: 'footwear', label: '鞋履', category: 'footwear' },
  { key: 'accessories', label: '服饰配饰', category: 'clothAcc' },
  { key: 'extra', label: '裸露状态与细节', category: 'exposure' }
];

export var PROSE_ZONE_OPTIONS = [
  { value: 'all', label: '通用' },
  { value: 'head', label: '头部/面部' },
  { value: 'neck', label: '颈肩/领口' },
  { value: 'upper', label: '胸腰/上身' },
  { value: 'lower', label: '下身/胯腿' },
  { value: 'back', label: '背面' }
];

export var REMOTE_TAG_DICT_SOURCES = {
  general: [
    'https://testingcf.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/general.csv',
    'https://cdn.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/general.csv',
    'https://raw.githubusercontent.com/amenorira/danbooru-tags-data-zh/main/tags/general.csv'
  ],
  character: [
    'https://testingcf.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/character.csv',
    'https://cdn.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/character.csv',
    'https://raw.githubusercontent.com/amenorira/danbooru-tags-data-zh/main/tags/character.csv'
  ],
  copyright: [
    'https://testingcf.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/copyright.csv',
    'https://cdn.jsdelivr.net/gh/amenorira/danbooru-tags-data-zh@main/tags/copyright.csv',
    'https://raw.githubusercontent.com/amenorira/danbooru-tags-data-zh/main/tags/copyright.csv'
  ]
};

export var BUILTIN_TAG_CATEGORIES = [
  {
    id: 'gender', label: '性别/人数', tags: [
      ['1girl', '一个女孩', '女|少女|女性'], ['1boy', '一个男孩', '男|少年|男性'], ['1other', '无性别/其他', '中性'],
      ['solo', '单人', '独照'], ['female', '女性'], ['male', '男性'], ['otoko no ko', '伪娘', '男の娘'],
      ['femboy', '男娘'], ['tomboy', '假小子'], ['crossdressing', '男装/女装'], ['futanari', '扶她'],
      ['flat chest', '贫乳/无胸'], ['androgynous', '中性气质'], ['bishounen', '美少年'], ['bishoujo', '美少女']
    ]
  },
  {
    id: 'age', label: '年龄气质', tags: [
      ['loli', '萝莉', '幼女'], ['shota', '正太'], ['young girl', '小女孩'], ['teenager', '青少年'],
      ['young woman', '年轻女性'], ['young man', '年轻男性'], ['adult', '成年'], ['mature female', '熟女', '御姐'],
      ['mature male', '熟男'], ['milf', '人妻/丰腴熟女'], ['onee-san', '大姐姐'], ['ojisan', '大叔', '中年男性'],
      ['elderly', '年长者'], ['old man', '老人/老爷爷'], ['delinquent', '不良少年/少女'], ['gyaru', '辣妹'],
      ['ojou-sama', '大小姐'], ['kuudere', '三无/冷美人'], ['tsundere', '傲娇'], ['gentleman', '绅士']
    ]
  },
  {
    id: 'body', label: '体型/肤色', tags: [
      ['slender', '纤细'], ['petite', '娇小'], ['slim', '苗条'], ['curvy', '曲线丰满'], ['plump', '丰满微胖'],
      ['chubby', '微胖'], ['fat', '肥胖'], ['ugly bastard', '丑陋肥宅', '本子胖大叔'], ['muscular', '肌肉发达'],
      ['muscular male', '肌肉男'], ['toned', '匀称有线条'], ['abs', '腹肌'], ['broad shoulders', '宽肩'],
      ['athletic', '健美'], ['tall', '高挑'], ['tall male', '高大男性'], ['short', '矮小'], ['wide hips', '宽臀'],
      ['narrow waist', '细腰'], ['long legs', '大长腿'], ['thick thighs', '肉感大腿'],
      ['small breasts', '小胸'], ['medium breasts', '中等胸部'], ['large breasts', '巨乳'],
      ['huge breasts', '爆乳'], ['gigantic breasts', '超巨乳'], ['sagging breasts', '略垂丰胸'],
      ['collarbone', '锁骨'], ['navel', '肚脐'], ['thigh gap', '大腿缝'],
      ['pale skin', '白皙皮肤'], ['fair skin', '浅色肌肤'], ['tan', '小麦色/晒黑'], ['dark skin', '深色皮肤'],
      ['dark-skinned female', '黑皮女性'], ['dark-skinned male', '黑皮男性'], ['tanlines', '晒痕'],
      ['glossy skin', '光泽肌肤'], ['sweaty', '微汗'], ['hairy', '体毛'], ['chest hair', '胸毛'],
      ['scar', '疤痕'], ['tattoo', '纹身'], ['body hair', '体毛细节'], ['veins', '青筋']
    ]
  },
  {
    id: 'hairColor', label: '发色', tags: [
      ['black hair', '黑发', '黒髪'], ['brown hair', '棕发', '茶发'], ['light brown hair', '浅棕发'],
      ['dark brown hair', '深棕发'], ['blonde hair', '金发', '黄发'], ['platinum blonde hair', '白金发'],
      ['white hair', '白发'], ['silver hair', '银发'], ['grey hair', '灰发'],
      ['red hair', '红发'], ['crimson hair', '绯红发'], ['orange hair', '橙发'], ['auburn hair', '赤褐发'],
      ['pink hair', '粉发'], ['light pink hair', '浅粉发'], ['purple hair', '紫发'], ['lavender hair', '薰衣草紫发'],
      ['blue hair', '蓝发'], ['light blue hair', '浅蓝发'], ['dark blue hair', '深蓝发'], ['aqua hair', '水蓝发'],
      ['green hair', '绿发'], ['mint hair', '薄荷绿发'], ['teal hair', '青绿发'], ['yellow hair', '亮黄发'],
      ['multicolored hair', '多色发'], ['two-tone hair', '双色发'], ['gradient hair', '渐变发'],
      ['streaked hair', '挑染发'], ['inner color', '内层挑染'], ['ombre hair', '渐层染发'], ['rainbow hair', '彩虹发']
    ]
  },
  {
    id: 'hairStyle', label: '发型/刘海', tags: [
      ['long hair', '长发'], ['very long hair', '超长发'], ['absurdly long hair', '及地长发'],
      ['medium hair', '中长发'], ['short hair', '短发'], ['very short hair', '超短发'],
      ['bald', '光头'], ['bob cut', '波波头'], ['hime cut', '姬发式', '公主切'], ['pixie cut', '精灵短发'],
      ['twintails', '双马尾'], ['low twintails', '低双马尾'], ['short twintails', '短双马尾'],
      ['ponytail', '马尾'], ['high ponytail', '高马尾'], ['low ponytail', '低马尾'], ['side ponytail', '侧马尾'],
      ['braid', '麻花辫'], ['twin braids', '双麻花辫'], ['side braid', '侧编发'], ['french braid', '法式辫'],
      ['hair bun', '丸子头'], ['double bun', '双丸子头'], ['side bun', '侧发髻'], ['drill hair', '双螺旋卷'],
      ['half updo', '半扎发'], ['wavy hair', '波浪卷发'], ['curly hair', '卷发'], ['straight hair', '直发'],
      ['messy hair', '凌乱发'], ['spiky hair', '刺猬头'], ['fluffy hair', '蓬松发'], ['wolf cut', '狼尾头'],
      ['slicked back', '背头'], ['crew cut', '寸头'], ['buzz cut', '平头'], ['bowl cut', '锅盖头'],
      ['bangs', '刘海'], ['blunt bangs', '齐刘海'], ['swept bangs', '斜刘海'], ['parted bangs', '分刘海'],
      ['asymmetrical bangs', '不对称刘海'], ['crossed bangs', '交叉刘海'], ['hair between eyes', '眼间垂发'],
      ['hair over eyes', '刘海遮眼', '遮眼'], ['hair over one eye', '遮单眼'], ['sidelocks', '鬓发'],
      ['ahoge', '呆毛'], ['floating hair', '飘逸长发'], ['wet hair', '湿发'], ['hair intakes', 'M字刘海']
    ]
  },
  {
    id: 'eyes', label: '瞳色/眼型', tags: [
      ['blue eyes', '蓝瞳'], ['light blue eyes', '浅蓝瞳'], ['aqua eyes', '水蓝瞳'], ['red eyes', '红瞳'],
      ['crimson eyes', '绯红瞳'], ['green eyes', '绿瞳'], ['emerald eyes', '翡翠绿瞳'], ['yellow eyes', '黄瞳'],
      ['golden eyes', '金瞳'], ['amber eyes', '琥珀瞳'], ['brown eyes', '棕瞳'], ['black eyes', '黑瞳'],
      ['grey eyes', '灰瞳'], ['purple eyes', '紫瞳'], ['violet eyes', '紫罗兰瞳'], ['pink eyes', '粉瞳'],
      ['orange eyes', '橙瞳'], ['white eyes', '白瞳'], ['heterochromia', '异色瞳'], ['gradient eyes', '渐变瞳'],
      ['tsurime', '吊眼角'], ['tareme', '垂眼角'], ['sanpaku', '三白眼'], ['jitome', '半眯眼/死鱼眼'],
      ['narrowed eyes', '微眯眼'], ['slit pupils', '竖瞳'], ['symbol-shaped pupils', '异形瞳'],
      ['heart-shaped pupils', '爱心瞳'], ['star-shaped pupils', '星形瞳'], ['glowing eyes', '发光眼'],
      ['empty eyes', '空洞眼'], ['thick eyelashes', '浓密睫毛'], ['long eyelashes', '长睫毛'],
      ['sharp eyes', '锐利眼神'], ['eyebags', '眼袋'], ['shaded eyes', '阴影遮眼'], ['no eyes', '无眼']
    ]
  },
  {
    id: 'face', label: '面部特征', tags: [
      ['faceless', '无脸', '无五官'], ['faceless male', '无脸男', '本子路人男'], ['faceless female', '无脸女'],
      ['shadowed face', '面部阴影'], ['hair over eyes', '刘海遮眼'], ['covered face', '遮面'],
      ['no nose', '无鼻'], ['no mouth', '无口'], ['blank face', '空白面庞'],
      ['mole', '痣'], ['mole under eye', '泪痣'], ['mole under mouth', '嘴角痣'], ['freckles', '雀斑'],
      ['blush', '脸红'], ['fang', '虎牙'], ['sharp teeth', '鲨鱼齿'], ['eyeliner', '眼线'],
      ['lipstick', '口红'], ['makeup', '妆容'], ['red lips', '红唇'], ['dimples', '酒窝'],
      ['facial hair', '胡须'], ['stubble', '胡茬'], ['beard', '大胡子'], ['mustache', '八字胡'],
      ['wrinkles', '皱纹'], ['eyebrows', '眉毛'], ['thick eyebrows', '浓眉'], ['bandaid on face', '创可贴']
    ]
  },
  {
    id: 'species', label: '种族/耳尾', tags: [
      ['human', '人类'], ['elf', '精灵'], ['pointy ears', '尖耳'], ['dark elf', '暗精灵'],
      ['cat ears', '猫耳'], ['cat tail', '猫尾'], ['fox ears', '狐耳'], ['fox tail', '狐尾'],
      ['wolf ears', '狼耳'], ['wolf tail', '狼尾'], ['dog ears', '犬耳'], ['rabbit ears', '兔耳'],
      ['horse ears', '马耳'], ['cow ears', '牛耳'], ['mouse ears', '鼠耳'], ['animal ears', '兽耳'],
      ['demon horns', '恶魔角'], ['horns', '角'], ['demon tail', '恶魔尾'], ['dragon horns', '龙角'],
      ['dragon tail', '龙尾'], ['succubus', '魅魔'], ['vampire', '吸血鬼'], ['angel wings', '天使翼'],
      ['demon wings', '恶魔翼'], ['bat wings', '蝙蝠翼'], ['fairy wings', '妖精翼'], ['halo', '光环'],
      ['robot', '机器人'], ['cyborg', '义体人'], ['slime', '史莱姆'], ['ghost', '幽灵']
    ]
  },
  {
    id: 'accessories', label: '固定配饰', tags: [
      ['glasses', '眼镜'], ['round eyewear', '圆框眼镜'], ['semi-rimless eyewear', '半框眼镜'],
      ['sunglasses', '墨镜'], ['eyepatch', '眼罩'], ['earrings', '耳环'], ['stud earrings', '耳钉'],
      ['hoop earrings', '圆环耳环'], ['piercing', '穿孔耳钉/唇钉'], ['hairpin', '发卡'],
      ['hairclip', '发夹'], ['hair ribbon', '发带'], ['hair bow', '头顶蝴蝶结'], ['headband', '发箍'],
      ['scrunchie', '发圈'], ['flower hair ornament', '花朵发饰'], ['necklace', '项链'],
      ['pendant', '吊坠'], ['choker', '颈圈'], ['ring', '戒指'], ['bracelet', '手链'],
      ['wristwatch', '手表'], ['mask', '口罩/面具'], ['fox mask', '狐狸面具']
    ]
  },
  {
    id: 'top', label: '上衣', tags: [
      ['shirt', '衬衫'], ['white shirt', '白衬衫'], ['collared shirt', '有领衬衫'], ['dress shirt', '正装衬衫'],
      ['unbuttoned shirt', '解扣衬衫'], ['t-shirt', 'T恤'], ['graphic shirt', '印花T恤'],
      ['blouse', '女式衬衫'], ['frilled shirt', '荷叶边衬衫'], ['sailor shirt', '水手服上衣'],
      ['serafuku', '水手服'], ['sweater', '毛衣'], ['turtleneck', '高领毛衣'], ['ribbed sweater', '罗纹毛衣'],
      ['virgin killer sweater', '露背毛衣'], ['hoodie', '卫衣'], ['crop top', '短款露脐上衣'],
      ['tank top', '背心'], ['camisole', '吊带背心'], ['tube top', '抹胸'], ['halterneck', '挂脖上衣'],
      ['polo shirt', 'Polo衫'], ['vest', '马甲'], ['sweater vest', '针织背心'], ['corset', '束腰胸衣'],
      ['bra', '文胸'], ['lace bra', '蕾丝文胸'], ['sports bra', '运动内衣'], ['bikini top', '比基尼上装'],
      ['short sleeves', '短袖'], ['long sleeves', '长袖'], ['sleeveless', '无袖'], ['puffy sleeves', '泡泡袖'],
      ['bare shoulders', '露肩'], ['off shoulder', '一字肩']
    ]
  },
  {
    id: 'bottom', label: '下装/裙装', tags: [
      ['skirt', '裙子'], ['miniskirt', '短裙'], ['pleated skirt', '百褶裙'], ['plaid skirt', '格纹裙'],
      ['pencil skirt', '包臀铅笔裙'], ['long skirt', '长裙'], ['frilled skirt', '荷叶边裙'],
      ['micro skirt', '超短裙'], ['high-waist skirt', '高腰裙'], ['suspender skirt', '背带裙'],
      ['shorts', '短裤'], ['denim shorts', '牛仔短裤'], ['dolphin shorts', '运动热裤'],
      ['pants', '长裤'], ['jeans', '牛仔裤'], ['slacks', '西裤'], ['cargo pants', '工装裤'],
      ['sweatpants', '运动长裤'], ['leggings', '打底裤'], ['yoga pants', '瑜伽裤'],
      ['panties', '内裤'], ['white panties', '白内裤'], ['lace panties', '蕾丝内裤'],
      ['striped panties', '条纹内裤'], ['thong', '丁字裤'], ['bikini bottom', '比基尼下装']
    ]
  },
  {
    id: 'dress', label: '连衣裙/套装', tags: [
      ['dress', '连衣裙'], ['sundress', '夏日连衣裙'], ['china dress', '旗袍', 'cheongsam'],
      ['evening gown', '晚礼服'], ['wedding dress', '婚纱'], ['lolita fashion', '洛丽塔'],
      ['gothic lolita', '哥特洛丽塔'], ['maid', '女仆装'], ['maid apron', '女仆围裙'],
      ['school uniform', '校服'], ['sailor uniform', '水手服套装'], ['office lady', 'OL通勤装'],
      ['business suit', '西装套装'], ['kimono', '和服'], ['yukata', '浴衣'], ['hanfu', '汉服'],
      ['miko', '巫女服'], ['nun', '修女服'], ['nurse', '护士服'], ['bunny girl', '兔女郎'],
      ['playboy bunny', '经典兔女郎'], ['leotard', '连体紧身衣'], ['bodysuit', '连体衣'],
      ['swimsuit', '泳装'], ['one-piece swimsuit', '连体泳衣'], ['school swimsuit', '死库水'],
      ['bikini', '比基尼'], ['micro bikini', '超小比基尼'], ['sling bikini', '细带比基尼'],
      ['pajamas', '睡衣'], ['nightgown', '睡裙'], ['babydoll', '蕾丝睡裙'], ['tracksuit', '运动服'],
      ['apron', '围裙'], ['naked apron', '裸体围裙'], ['nude', '全裸'], ['completely nude', '完全裸体'],
      ['topless', '上身赤裸'], ['bottomless', '下身赤裸']
    ]
  },
  {
    id: 'outer', label: '外套', tags: [
      ['jacket', '夹克'], ['blazer', '西装外套'], ['cardigan', '针织开衫'], ['coat', '大衣'],
      ['trench coat', '风衣'], ['winter coat', '冬季大衣'], ['cape', '斗篷'], ['cloak', '披风'],
      ['hooded jacket', '连帽夹克'], ['leather jacket', '皮夹克'], ['denim jacket', '牛仔夹克'],
      ['lab coat', '白大褂'], ['robe', '长袍'], ['shawl', '披肩'], ['haori', '羽织'], ['open jacket', '敞开外套']
    ]
  },
  {
    id: 'legwear', label: '袜类', tags: [
      ['socks', '短袜'], ['white socks', '白袜'], ['ankle socks', '船袜/短袜'], ['loose socks', '泡泡袜'],
      ['kneehighs', '及膝袜'], ['thighhighs', '大腿袜', '过膝袜'], ['black thighhighs', '黑过膝袜'],
      ['white thighhighs', '白过膝袜'], ['striped thighhighs', '条纹过膝袜'], ['lace-trimmed thighhighs', '蕾丝边过膝袜'],
      ['pantyhose', '连裤袜'], ['black pantyhose', '黑丝', '黑色连裤袜'], ['white pantyhose', '白丝'],
      ['fishnets', '渔网袜'], ['garter straps', '吊袜带'], ['garter belt', '吊袜腰带'], ['zettai ryouiki', '绝对领域'],
      ['bare legs', '光腿'], ['torn pantyhose', '破洞黑丝']
    ]
  },
  {
    id: 'footwear', label: '鞋履', tags: [
      ['shoes', '鞋子'], ['loafers', '乐福鞋'], ['brown loafers', '棕色乐福鞋'], ['mary janes', '玛丽珍鞋'],
      ['sneakers', '运动鞋'], ['high heels', '高跟鞋'], ['pumps', '浅口高跟鞋'], ['stiletto heels', '细跟高跟'],
      ['boots', '靴子'], ['ankle boots', '短靴'], ['knee boots', '长靴'], ['thigh boots', '过膝长靴'],
      ['sandals', '凉鞋'], ['slippers', '拖鞋'], ['flats', '平底鞋'], ['barefoot', '赤脚']
    ]
  },
  {
    id: 'clothAcc', label: '服饰配饰/材质', tags: [
      ['necktie', '领带'], ['bow tie', '领结'], ['neckerchief', '领巾'], ['ribbon', '丝带'],
      ['red ribbon', '红丝带'], ['bow', '蝴蝶结'], ['maid headdress', '女仆头饰'], ['beret', '贝雷帽'],
      ['cap', '鸭舌帽'], ['straw hat', '草帽'], ['witch hat', '魔女帽'], ['gloves', '手套'],
      ['white gloves', '白手套'], ['black gloves', '黑手套'], ['elbow gloves', '过肘长手套'],
      ['fingerless gloves', '露指手套'], ['belt', '腰带'], ['sash', '腰带/绶带'], ['scarf', '围巾'],
      ['bag', '包包'], ['shoulder bag', '单肩包'], ['backpack', '双肩包'], ['id card', '工牌'],
      ['lace', '蕾丝'], ['frills', '荷叶边'], ['plaid', '格纹'], ['striped', '条纹'],
      ['see-through', '透视/薄纱'], ['wet clothes', '湿透衣物'], ['clothes lift', '掀衣'],
      ['tight', '紧身'], ['oversized', '宽松大码'], ['off-shoulder', '露肩']
    ]
  },
  {
    id: 'exposure', label: '裸露与状态', tags: [
      ['nude', '全裸'], ['completely nude', '完全赤裸', '一丝不挂'], ['topless', '半裸/无上衣', '赤裸上身'],
      ['bottomless', '无下装', '下身真空'], ['no bra', '真空/不穿文胸'], ['no panties', '不穿内裤', '下身真空'],
      ['no underwear', '不穿内衣'], ['no clothes', '未穿衣物'],
      ['bare breasts', '裸胸/裸乳'], ['nipples', '乳头'], ['areolae', '乳晕'], ['erect nipples', '挺立乳头'],
      ['cleavage', '乳沟'], ['sideboob', '侧乳'], ['underboob', '下乳'],
      ['bare shoulders', '露肩'], ['bare back', '露背'], ['bare midriff', '露腰腹'], ['navel', '肚脐'], ['collarbone', '锁骨'],
      ['bare legs', '光腿'], ['barefoot', '赤脚'], ['thigh gap', '大腿缝'],
      ['pussy', '阴部'], ['ass', '臀部'], ['pubic hair', '阴毛'], ['penis', '阴茎'], ['erection', '勃起'],
      ['open shirt', '敞开衬衫'], ['open jacket', '敞开外套'], ['shirt lift', '掀上衣'], ['skirt lift', '掀裙子'],
      ['dress lift', '掀连衣裙'], ['clothes lift', '掀衣'], ['panties aside', '拨开内裤'], ['bra pull', '扯下文胸'],
      ['nipple slip', '乳头滑出/走光'], ['wardrobe malfunction', '走光/衣物错位'], ['torn clothes', '破损衣物'],
      ['wet clothes', '湿透衣物'], ['see-through', '透视/薄纱'], ['nipples through clothes', '隔衣凸点'],
      ['clothes pull', '拉扯衣物'], ['partially undressed', '半脱/衣衫不整'], ['disheveled clothes', '衣物凌乱'],
      ['naked apron', '裸体围裙'], ['naked shirt', '裸穿衬衫'], ['naked ribbon', '裸体丝带']
    ]
  },
  {
    id: 'uc', label: '常用排除负面', tags: [
      ['clothes', '衣服'], ['clothing', '服装'], ['shirt', '衬衫'], ['pants', '长裤'], ['skirt', '裙子'],
      ['dress', '连衣裙'], ['underwear', '内衣'], ['bra', '文胸'], ['panties', '内裤'], ['socks', '袜子'],
      ['shoes', '鞋子'], ['swimsuit', '泳装'], ['bikini', '比基尼'], ['uniform', '制服'],
      ['detailed face', '精细面庞'], ['eyes', '眼睛'], ['nose', '鼻子'], ['mouth', '嘴巴'],
      ['pupil', '瞳孔'], ['iris', '虹膜'], ['eyebrows', '眉毛'], ['eyelashes', '睫毛'],
      ['hat', '帽子'], ['glasses', '眼镜'], ['lowres', '低分辨率'], ['blurry', '模糊']
    ]
  }
];

export var BUILTIN_FANDOM_CHARS = [
  { tag: 'hatsune miku', zh: '初音未来', aliases: ['miku', '初音', '葱娘'], copyright: 'vocaloid', copyrightZh: 'VOCALOID', notes: '双马尾蓝绿发虚拟歌姬' },
  { tag: 'hakurei reimu', zh: '博丽灵梦', aliases: ['灵梦', '红白'], copyright: 'touhou', copyrightZh: '东方Project', notes: '博丽神社巫女' },
  { tag: 'kirisame marisa', zh: '雾雨魔理沙', aliases: ['魔理沙'], copyright: 'touhou', copyrightZh: '东方Project', notes: '普通魔法使' },
  { tag: 'izayoi sakuya', zh: '十六夜咲夜', aliases: ['咲夜', '女仆长'], copyright: 'touhou', copyrightZh: '东方Project', notes: '红魔馆女仆长' },
  { tag: 'remilia scarlet', zh: '蕾米莉亚·斯卡雷特', aliases: ['大小姐', '蕾咪'], copyright: 'touhou', copyrightZh: '东方Project', notes: '红魔馆主人' },
  { tag: 'flandre scarlet', zh: '芙兰朵露·斯卡雷特', aliases: ['二小姐', '芙兰'], copyright: 'touhou', copyrightZh: '东方Project', notes: '红魔馆吸血鬼妹妹' },
  { tag: 'komeiji koishi', zh: '古明地恋', aliases: ['恋恋'], copyright: 'touhou', copyrightZh: '东方Project', notes: '无意识妖怪' },
  { tag: 'artoria pendragon (fate)', zh: '阿尔托莉雅·潘德拉贡', aliases: ['saber', '呆毛王', '骑士王'], copyright: 'fate (series)', copyrightZh: 'Fate系列', notes: '亚瑟王从者' },
  { tag: 'tohsaka rin', zh: '远坂凛', aliases: ['凛'], copyright: 'fate (series)', copyrightZh: 'Fate系列', notes: '黑长直双马尾魔术师' },
  { tag: 'matou sakura', zh: '间桐樱', aliases: ['樱'], copyright: 'fate (series)', copyrightZh: 'Fate系列', notes: '紫发温和少女' },
  { tag: 'jeanne d\'arc (fate)', zh: '贞德', aliases: ['白贞'], copyright: 'fate (series)', copyrightZh: 'Fate系列', notes: '金发麻花辫圣女' },
  { tag: 'furina (genshin impact)', zh: '芙宁娜', aliases: ['水神', '芙芙'], copyright: 'genshin impact', copyrightZh: '原神', notes: '枫丹水神' },
  { tag: 'raiden shogun', zh: '雷电将军', aliases: ['影', '巴尔泽布'], copyright: 'genshin impact', copyrightZh: '原神', notes: '稻妻雷神' },
  { tag: 'hu tao (genshin impact)', zh: '胡桃', aliases: ['堂主'], copyright: 'genshin impact', copyrightZh: '原神', notes: '往生堂堂主' },
  { tag: 'ganyu (genshin impact)', zh: '甘雨', aliases: ['椰羊'], copyright: 'genshin impact', copyrightZh: '原神', notes: '半仙秘书' },
  { tag: 'keqing (genshin impact)', zh: '刻晴', aliases: ['玉衡星'], copyright: 'genshin impact', copyrightZh: '原神', notes: '璃月七星' },
  { tag: 'nahida (genshin impact)', zh: '纳西妲', aliases: ['草神', '小吉祥草王'], copyright: 'genshin impact', copyrightZh: '原神', notes: '须弥草神' },
  { tag: 'firefly (honkai: star rail)', zh: '流萤', aliases: ['萨姆'], copyright: 'honkai: star rail', copyrightZh: '崩坏：星穹铁道', notes: '星核猎手' },
  { tag: 'kafka (honkai: star rail)', zh: '卡芙卡', aliases: ['妈'], copyright: 'honkai: star rail', copyrightZh: '崩坏：星穹铁道', notes: '紫红发御姐' },
  { tag: 'silver wolf (honkai: star rail)', zh: '银狼', aliases: ['狼宝'], copyright: 'honkai: star rail', copyrightZh: '崩坏：星穹铁道', notes: '天才黑客' },
  { tag: 'hina (blue archive)', zh: '空崎日奈', aliases: ['日奈', 'hina'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '歌赫娜风纪委员长' },
  { tag: 'shiroko (blue archive)', zh: '砂狼白子', aliases: ['白子'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '阿拜多斯骑行狼耳' },
  { tag: 'yuuka (blue archive)', zh: '早濑优香', aliases: ['优香', '100kg'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '千年科学学园会计' },
  { tag: 'toki (blue archive)', zh: '飞鸟马时', aliases: ['时'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '女仆特工' },
  { tag: 'asuna (blue archive)', zh: '一之濑明日奈', aliases: ['明日奈'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '兔女郎女仆' },
  { tag: 'mika (blue archive)', zh: '圣园未花', aliases: ['未花'], copyright: 'blue archive', copyrightZh: '蔚蓝档案', notes: '粉发天使翼公主' },
  { tag: 'amiya (arknights)', zh: '阿米娅', aliases: ['阿米驴'], copyright: 'arknights', copyrightZh: '明日方舟', notes: '罗德岛领袖' },
  { tag: 'texas (arknights)', zh: '德克萨斯', aliases: ['德狗'], copyright: 'arknights', copyrightZh: '明日方舟', notes: '企鹅物流狼耳' },
  { tag: 'surtr (arknights)', zh: '史尔特尔', aliases: ['42姐'], copyright: 'arknights', copyrightZh: '明日方舟', notes: '红发炎魔大剑' },
  { tag: 'rem (re:zero)', zh: '雷姆', aliases: ['蕾姆'], copyright: 're:zero kara hajimeru isekai seikatsu', copyrightZh: 'Re:从零开始的异世界生活', notes: '蓝发遮眼女仆' },
  { tag: 'emilia (re:zero)', zh: '爱蜜莉雅', aliases: ['EMT'], copyright: 're:zero kara hajimeru isekai seikatsu', copyrightZh: 'Re:从零开始的异世界生活', notes: '银发半精灵' },
  { tag: 'frieren', zh: '芙莉莲', aliases: ['老太婆'], copyright: 'sousou no frieren', copyrightZh: '葬送的芙莉莲', notes: '银发双马尾精灵法师' },
  { tag: 'fern (sousou no frieren)', zh: '菲伦', aliases: ['肥伦'], copyright: 'sousou no frieren', copyrightZh: '葬送的芙莉莲', notes: '紫长发年轻法师' },
  { tag: 'makima (chainsaw man)', zh: '玛奇玛', aliases: ['支配恶魔'], copyright: 'chainsaw man', copyrightZh: '电锯人', notes: '金瞳圈眼红发御姐' },
  { tag: 'power (chainsaw man)', zh: '帕瓦', aliases: ['血魔'], copyright: 'chainsaw man', copyrightZh: '电锯人', notes: '红角金粉发恶魔' },
  { tag: 'yor briar', zh: '约尔·福杰', aliases: ['荆棘公主'], copyright: 'spy x family', copyrightZh: '间谍过家家', notes: '黑长发红瞳杀手' },
  { tag: 'asuka langley', zh: '明日香', aliases: ['香香'], copyright: 'neon genesis evangelion', copyrightZh: '新世纪福音战士', notes: '红发双马尾驾驶员' },
  { tag: 'ayanami rei', zh: '绫波丽', aliases: ['丽'], copyright: 'neon genesis evangelion', copyrightZh: '新世纪福音战士', notes: '蓝短发红瞳三无少女' },
  { tag: 'tifa lockhart', zh: '蒂法', aliases: ['tifa'], copyright: 'final fantasy vii', copyrightZh: '最终幻想VII', notes: '黑长发红瞳格斗家' },
  { tag: '2b (nier:automata)', zh: '2B', aliases: ['寄叶二号B型'], copyright: 'nier:automata', copyrightZh: '尼尔：机械纪元', notes: '银发眼罩黑裙人造人' },
  { tag: 'asuna (sao)', zh: '结城明日奈', aliases: ['亚丝娜', '明日奈', 'asuna', 'yuuki asuna', 'asuna (sword art online)'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: '栗色长发琥珀瞳' },
  { tag: 'sinon', zh: '诗乃', aliases: ['西农', 'sinon', '朝田诗乃', 'sinon (sword art online)'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: 'GGO虚拟形态：水蓝短发青瞳无眼镜' },
  { tag: 'asada shino', zh: '朝田诗乃', aliases: ['诗乃', 'shino', 'asada shino'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: 'SAO现实形态：黑短发黑瞳半框眼镜' },
  { tag: 'kirigaya suguha', zh: '桐谷直叶', aliases: ['直叶', 'suguha'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: 'SAO现实形态：黑短发' },
  { tag: 'leafa (sao)', zh: '莉法', aliases: ['桐谷直叶', '直叶', 'leafa', 'lyfa'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: 'ALO妖精形态：金长发马尾绿瞳尖耳' },
  { tag: 'kirito', zh: '桐人', aliases: ['桐谷和人', 'kirito'], copyright: 'sword art online', copyrightZh: '刀剑神域', notes: '黑短发黑瞳剑士' },
  { tag: 'changli (wuthering waves)', zh: '长离', aliases: ['changli'], copyright: 'wuthering waves', copyrightZh: '鸣潮', notes: '赤橙渐变长发金瞳' },
  { tag: 'jinhsi (wuthering waves)', zh: '今汐', aliases: ['jinhsi'], copyright: 'wuthering waves', copyrightZh: '鸣潮', notes: '银白长发青瞳龙角' },
  { tag: 'danjin (wuthering waves)', zh: '丹瑾', aliases: ['danjin'], copyright: 'wuthering waves', copyrightZh: '鸣潮', notes: '绯红双马尾红瞳' },
  { tag: 'camellya (wuthering waves)', zh: '椿', aliases: ['camellya'], copyright: 'wuthering waves', copyrightZh: '鸣潮', notes: '银白红尖双马尾红瞳' }
];

export var BUILTIN_GLOBAL_OUTFITS = [
  {
    id: 'builtin-outfit-nude',
    name: '全裸',
    folder: '基础状态',
    builtin: true,
    parts: {
      top: [],
      bottom: [],
      dress: ['1.4::nude::', '1.5::completely nude::', 'unclothed', 'naked', '1.3::no clothes::', '1.3::no underwear::'],
      outer: [],
      legwear: ['bare legs'],
      footwear: ['barefoot'],
      accessories: ['exposed skin'],
      extra: ['no bra', 'no panties', 'bare shoulders', 'bare back', 'collarbone', '1.3::bare breasts::', '1.3::nipples::', 'areolae', 'navel']
    },
    prose: [
      {
        id: 'builtin-nude-prose',
        label: '全裸无衣锁定',
        text: 'completely naked body with unobstructed bare skin, bare shoulders and collarbone, wearing no garments or undergarments of any kind',
        weight: 1.25,
        zone: 'all',
        enabled: true
      }
    ],
    uc: ['clothes', 'clothing', 'dress', 'shirt', 'top', 'blouse', 'sweater', 'tank top', 'camisole', 'collar', 'sailor collar', 'neckline', 'sleeves', 'straps', 'spaghetti straps', 'skirt', 'pants', 'shorts', 'jacket', 'underwear', 'bra', 'panties', 'lingerie', 'swimsuit', 'bikini', 'socks', 'thighhighs', 'pantyhose', 'shoes', 'boots', 'uniform', 'apron', 'towel', 'clothed', 'dressed']
  },
  {
    id: 'builtin-outfit-topless',
    name: '半裸·无上衣',
    folder: '基础状态',
    builtin: true,
    parts: {
      top: [],
      bottom: [],
      dress: [],
      outer: [],
      legwear: [],
      footwear: [],
      accessories: [],
      extra: ['1.5::topless::', '1.4::bare breasts::', '1.4::nipples::', '1.2::areolae::', '1.3::no bra::', 'bare shoulders', 'bare back', 'collarbone', 'navel']
    },
    uc: ['shirt', 'top', 'blouse', 't-shirt', 'bra', 'sweater', 'tank top', 'camisole', 'collar', 'sailor collar', 'neckline', 'sleeves', 'straps', 'spaghetti straps', 'jacket', 'coat', 'dress', 'bikini top', 'clothed']
  },
  {
    id: 'builtin-outfit-naked-apron',
    name: '裸体围裙',
    folder: '基础状态',
    builtin: true,
    parts: {
      top: [],
      bottom: [],
      dress: ['1.4::naked apron::', 'white frilled apron', 'waist bow'],
      outer: [],
      legwear: ['bare legs'],
      footwear: ['barefoot'],
      accessories: ['frilled straps'],
      extra: ['1.4::no clothes::', '1.3::no bra::', '1.3::no panties::', '1.3::sideboob::', '1.3::bare back::', 'bare shoulders', 'bare breasts', 'nipples', 'exposed skin']
    },
    uc: ['shirt', 'dress', 'skirt', 'pants', 'shorts', 'bra', 'panties', 'underwear', 'shoes']
  },
  {
    id: 'builtin-outfit-naked-shirt',
    name: '裸穿宽大衬衫',
    folder: '基础状态',
    builtin: true,
    parts: {
      top: ['1.3::oversized white dress shirt::', '1.2::naked shirt::', 'unbuttoned collar', 'long sleeves', 'loose cuffs'],
      bottom: [],
      dress: [],
      outer: [],
      legwear: ['bare legs'],
      footwear: ['barefoot'],
      accessories: ['exposed collarbone'],
      extra: ['1.4::bottomless::', '1.3::no bra::', '1.3::no panties::', 'cleavage', 'bare shoulders', 'thigh gap']
    },
    uc: ['pants', 'shorts', 'skirt', 'panties', 'bra', 'underwear', 'shoes', 'socks']
  },
  {
    id: 'builtin-outfit-sailor',
    name: '水手服（JK制服）',
    folder: '校园制服',
    builtin: true,
    parts: {
      top: ['1.2::sailor shirt::', 'white shirt', 'serafuku', '1.2::navy sailor collar::', 'short sleeves', '1.2::red neckerchief::', 'school emblem'],
      bottom: ['1.2::navy pleated skirt::', 'miniskirt', 'high-waist skirt'],
      dress: ['school uniform', 'sailor uniform'],
      outer: [],
      legwear: ['white ankle socks', 'zettai ryouiki'],
      footwear: ['brown loafers', 'leather shoes'],
      accessories: ['white ribbon trim'],
      extra: ['neat collar', 'crisp fabric']
    },
    uc: ['blazer', 'tie']
  },
  {
    id: 'builtin-outfit-blazer',
    name: '学院西装制服',
    folder: '校园制服',
    builtin: true,
    parts: {
      top: ['white collared shirt', 'dress shirt', 'beige sweater vest', 'red ribbon bow tie'],
      bottom: ['plaid pleated skirt', 'miniskirt', 'grey plaid'],
      dress: ['school uniform'],
      outer: ['navy blazer', 'unbuttoned jacket', 'gold buttons', 'school crest'],
      legwear: ['black kneehighs', 'socks'],
      footwear: ['brown loafers'],
      accessories: ['collared shirt cuffs'],
      extra: ['layered uniform', 'tailored fit']
    },
    uc: ['sailor collar', 'serafuku']
  },
  {
    id: 'builtin-outfit-maid',
    name: '经典女仆装',
    folder: '职业与角色',
    builtin: true,
    parts: {
      top: ['puffy short sleeves', 'white peter pan collar', 'black ribbon bow'],
      bottom: ['layered frilled skirt', 'knee-length skirt', 'petticoat'],
      dress: ['1.2::maid::', '1.3::black maid dress::', '1.3::white maid apron::', 'frilled apron', 'waist bow'],
      outer: [],
      legwear: ['1.2::white thighhighs::', 'lace-trimmed thighhighs', 'garter straps'],
      footwear: ['black mary janes', 'low heels'],
      accessories: ['maid headdress', 'white frilled headband', 'white wrist cuffs'],
      extra: ['victorian maid style', 'lace trim']
    },
    uc: []
  },
  {
    id: 'builtin-outfit-ol',
    name: '白衬衫 OL 通勤装',
    folder: '职业与角色',
    builtin: true,
    parts: {
      top: ['white button-up collared shirt', 'fitted blouse', 'long sleeves', 'slightly unbuttoned collar'],
      bottom: ['1.2::black high-waist pencil skirt::', 'tight skirt', 'knee-length skirt', 'back slit skirt'],
      dress: ['office lady'],
      outer: [],
      legwear: ['1.3::black pantyhose::', '1.2::sheer pantyhose::', '20 denier'],
      footwear: ['black stiletto heels', 'pointed pumps'],
      accessories: ['leather belt', 'id card lanyard', 'silver wristwatch'],
      extra: ['form-fitting', 'professional attire', 'tucked-in shirt']
    },
    uc: ['pleated skirt', 'school uniform']
  },
  {
    id: 'builtin-outfit-casual',
    name: '清新日常休闲装',
    folder: '日常与休闲',
    builtin: true,
    parts: {
      top: ['white fitted t-shirt', 'crew neck', 'short sleeves', 'casual top'],
      bottom: ['light blue high-waist denim shorts', 'cuffed hem', 'denim texture'],
      dress: ['casual clothes'],
      outer: ['beige oversized knitted cardigan', 'open cardigan', 'rolled sleeves'],
      legwear: ['white ankle socks', 'bare legs'],
      footwear: ['white canvas sneakers'],
      accessories: ['thin belt', 'small canvas shoulder bag'],
      extra: ['relaxed fit', 'everyday outfit']
    },
    uc: ['formal', 'suit']
  },
  {
    id: 'builtin-outfit-sleepwear',
    name: '居家睡衣 / 吊带裙',
    folder: '日常与休闲',
    builtin: true,
    parts: {
      top: ['spaghetti straps', 'lace-trimmed neckline', 'ribbon bow at chest'],
      bottom: [],
      dress: ['nightgown', 'satin slip dress', 'white silk babydoll', 'short nightdress', 'loose flowy hem'],
      outer: [],
      legwear: ['bare legs'],
      footwear: ['barefoot'],
      accessories: ['delicate lace', 'slightly sheer fabric'],
      extra: ['sleepwear', 'soft silky texture', 'bare shoulders', 'collarbone', 'cleavage', 'bare back']
    },
    uc: ['shoes', 'outdoor clothes', 'jacket']
  },
  {
    id: 'builtin-outfit-bikini',
    name: '比基尼泳装',
    folder: '日常与休闲',
    builtin: true,
    parts: {
      top: ['white string bikini top', 'triangle bikini', 'halterneck straps', 'tie front'],
      bottom: ['side-tie bikini bottom', 'low-waist swimwear'],
      dress: ['bikini', 'swimsuit', 'two-piece swimsuit'],
      outer: [],
      legwear: ['bare legs'],
      footwear: ['barefoot'],
      accessories: ['bare shoulders', 'exposed midriff', 'navel', 'collarbone'],
      extra: ['beachwear', 'minimal coverage', 'cleavage', 'bare back', 'sideboob']
    },
    uc: ['jacket', 'coat', 'sweater', 'pants', 'skirt', 'shoes', 'socks']
  },
  {
    id: 'builtin-outfit-male-casual',
    name: '男士日常便服',
    folder: '日常与休闲',
    builtin: true,
    parts: {
      top: ['grey cotton t-shirt', 'crew neck', 'plain casual tee'],
      bottom: ['dark blue straight jeans', 'casual denim pants', 'leather belt'],
      dress: ['casual male clothes'],
      outer: ['open dark plaid flannel shirt', 'rolled-up sleeves'],
      legwear: ['dark ankle socks'],
      footwear: ['black casual sneakers'],
      accessories: ['simple wristwatch'],
      extra: ['everyday menswear', 'relaxed silhouette']
    },
    uc: ['skirt', 'dress', 'heels', 'bra', 'panties']
  }
];

export var BUILTIN_GLOBAL_CHARS = [
  {
    id: 'builtin-faceless-male',
    builtin: true,
    kind: 'oc',
    name: '无脸男',
    folder: '常用路人',
    aliases: ['无脸路人', '路人男', '男主视角', 'mob', 'faceless', 'protagonist'],
    nameTag: '',
    copyright: '',
    useDefaultOutfit: false,
    role: '无脸路人 / 默认男性角色',
    appearance: '典型无脸男性路人角色，额前碎发与阴影彻底遮住双眼与上半张脸，身材普通偏结实，存在感克制。',
    personality: '',
    traits: {
      gender: ['1boy', 'male', '1.5::faceless male::'],
      age: ['adult', 'young man'],
      body: ['average build', 'broad shoulders', 'slightly muscular', 'short neck', 'fair skin', 'veiny hands', 'large hands'],
      hairColor: ['dark brown hair', 'black hair'],
      hairStyle: ['short messy hair', 'medium-short bangs', '1.4::hair over eyes::', '1.4::heavy bangs covering eyes::', 'uncombed hair'],
      eyes: ['1.4::no eyes::', '1.3::hidden eyes::', 'covered eyes', 'shaded eyes'],
      face: ['1.5::faceless::', '1.3::shadowed face::', '1.3::dark shadow over upper face::', 'no nose', 'blank upper face', 'obscured face', 'plain lower face'],
      species: ['human'],
      accessories: [],
      extra: ['generic anime guy', 'plain appearance', 'hentai protagonist hairstyle', 'face obscured by shadow']
    },
    activeOutfitId: 'builtin-outfit-male-casual',
    outfitOverride: { add: [], remove: [] },
    defaultUc: ['detailed face', 'handsome face', 'pretty boy', 'bishounen', 'sparkling eyes', 'visible eyes', 'irises', 'pupils', 'expressive eyes', 'eyelashes', 'detailed nose', 'makeup', 'long hair', 'feminine']
  }
];

function tcTrim(v) { return String(v === undefined || v === null ? '' : v).trim(); }

export function stripNaiTagWeight(tag) {
  var s = tcTrim(tag);
  if (!s) { return ''; }
  /* 剥离 NAI V4/V5 权重语法 1.2::tag:: 或 1.2::tag :: */
  var m = /^-?\d+(?:\.\d+)?::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) { s = tcTrim(m[1]); }
  /* 剥离常见括号权重 {tag} / [tag] / (tag:1.2) */
  s = s.replace(/^[{[(]+/, '').replace(/[}\])]+$/, '');
  s = s.replace(/:\s*-?\d+(?:\.\d+)?\s*$/, '');
  return tcTrim(s);
}

export function splitWeightedTags(raw) {
  var s = String(raw === undefined || raw === null ? '' : raw);
  var out = [];
  var cur = '';
  var inNum = false;
  var depth = 0;
  var len = s.length;
  for (var i = 0; i < len; i++) {
    var ch = s.charAt(i);
    if (ch === ':' && i + 1 < len && s.charAt(i + 1) === ':') {
      cur += '::';
      i++;
      if (!inNum) {
        if (/[-+]?\d+(?:\.\d+)?::$/.test(cur)) { inNum = true; }
      } else {
        inNum = false;
      }
      continue;
    }
    if (!inNum && (ch === '{' || ch === '[')) { depth++; cur += ch; continue; }
    if (!inNum && (ch === '}' || ch === ']') && depth > 0) { depth--; cur += ch; continue; }
    if (!inNum && depth === 0 && (ch === ',' || ch === '，' || ch === '\n')) {
      var trimmed = cur.trim().replace(/^,+|,+$/g, '').trim();
      if (trimmed) { out.push(trimmed); }
      cur = '';
      continue;
    }
    cur += ch;
  }
  var tail = cur.trim().replace(/^,+|,+$/g, '').trim();
  if (tail) { out.push(tail); }
  return out;
}

export function parseWeightedTag(raw) {
  var s = tcTrim(raw);
  if (!s) { return { weight: null, tag: '', kind: 'none' }; }
  var m = /^([-+]?\d+(?:\.\d+)?)::([\s\S]*?)\s*::\s*$/.exec(s);
  if (m) {
    var num = Number(m[1]);
    return { weight: Number.isFinite(num) ? num : null, tag: tcTrim(m[2]), kind: 'num' };
  }
  var up = 0;
  var t = s;
  while (t.length >= 2 && t.charAt(0) === '{' && t.charAt(t.length - 1) === '}') {
    t = t.slice(1, -1); up++;
  }
  if (up > 0) {
    return { weight: Number(Math.pow(1.05, up).toFixed(2)), tag: tcTrim(t), kind: 'brace' };
  }
  var dn = 0;
  t = s;
  while (t.length >= 2 && t.charAt(0) === '[' && t.charAt(t.length - 1) === ']') {
    t = t.slice(1, -1); dn++;
  }
  if (dn > 0) {
    return { weight: Number(Math.pow(1.05, -dn).toFixed(2)), tag: tcTrim(t), kind: 'brace' };
  }
  return { weight: null, tag: s, kind: 'none' };
}

export function formatWeightedTag(baseTag, weight) {
  var tag = tcTrim(stripNaiTagWeight(baseTag));
  if (!tag) { return ''; }
  if (weight === null || weight === undefined || weight === '') { return tag; }
  var w = Number(weight);
  if (!Number.isFinite(w) || Math.abs(w - 1) < 0.001) { return tag; }
  var cleanW = Number(w.toFixed(2));
  return cleanW + '::' + tag + (/\d$/.test(tag) ? ' ::' : '::');
}

export function normalizeTagKey(tag) {
  return stripNaiTagWeight(tag).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeTagList(v) {
  var raw = [];
  if (Array.isArray(v)) {
    for (var ri = 0; ri < v.length; ri++) {
      var piece = splitWeightedTags(v[ri]);
      for (var pi = 0; pi < piece.length; pi++) { raw.push(piece[pi]); }
    }
  } else if (typeof v === 'string') {
    raw = splitWeightedTags(v);
  }
  var out = [], seenIdx = Object.create(null);
  for (var i = 0; i < raw.length; i++) {
    var t = tcTrim(raw[i]).replace(/^,+|,+$/g, '').trim();
    if (!t) { continue; }
    var k = normalizeTagKey(t);
    if (!k) { continue; }
    if (seenIdx[k] !== undefined) {
      out[seenIdx[k]] = t;
      continue;
    }
    seenIdx[k] = out.length;
    out.push(t);
  }
  return out;
}

var PROSE_ZONES = { all: 1, head: 1, neck: 1, upper: 1, lower: 1, back: 1 };

export function normalizeProseSegment(raw, idx) {
  var obj = null, rawText = '', explicitWeight;
  if (typeof raw === 'string') {
    rawText = tcTrim(raw);
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw;
    rawText = tcTrim(raw.text !== undefined ? raw.text : (raw.content !== undefined ? raw.content : (raw.prompt !== undefined ? raw.prompt : '')));
    if (raw.weight !== undefined && raw.weight !== null && raw.weight !== '') {
      var wn = Number(raw.weight);
      if (Number.isFinite(wn)) { explicitWeight = wn; }
    }
  } else {
    return null;
  }
  if (!rawText) { return null; }
  rawText = rawText.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  var outerM = /^([-+]?\d+(?:\.\d+)?)::([\s\S]*?)\s*::\s*$/.exec(rawText);
  if (outerM) {
    var ow = Number(outerM[1]);
    if (explicitWeight === undefined && Number.isFinite(ow)) { explicitWeight = ow; }
    rawText = tcTrim(outerM[2]);
  }
  var text = rawText.replace(/"/g, '').replace(/::/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[,，\s]+|[,，\s]+$/g, '').trim();
  if (!text) { return null; }
  var w = explicitWeight !== undefined ? Math.max(-5, Math.min(5, Number(explicitWeight.toFixed(2)))) : 1;
  if (!Number.isFinite(w) || Math.abs(w - 1) < 0.001) { w = 1; }
  var rawZone = obj && typeof obj.zone === 'string' ? tcTrim(obj.zone).toLowerCase() : 'all';
  var zone = PROSE_ZONES[rawZone] ? rawZone : 'all';
  var label = obj && typeof obj.label === 'string' ? tcTrim(obj.label).replace(/\r?\n+/g, ' ') : '';
  var id = obj && typeof obj.id === 'string' && tcTrim(obj.id) ? tcTrim(obj.id) : ('prose-' + ((typeof idx === 'number' ? idx : 0) + 1));
  return {
    id: id,
    label: label,
    text: text,
    weight: w,
    zone: zone,
    enabled: obj ? obj.enabled !== false : true
  };
}

export function normalizeProseList(raw) {
  var list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  var out = [], seenIdx = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var seg = normalizeProseSegment(list[i], out.length);
    if (!seg) { continue; }
    var key = seg.text.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key) { continue; }
    if (seenIdx[key] !== undefined) {
      out[seenIdx[key]] = seg;
      continue;
    }
    seenIdx[key] = out.length;
    out.push(seg);
  }
  return out;
}

export function formatProseSegment(seg) {
  var norm = normalizeProseSegment(seg, 0);
  if (!norm || norm.enabled === false || !norm.text) { return ''; }
  if (Math.abs(norm.weight - 1) < 0.001) { return norm.text; }
  var w = Number(norm.weight.toFixed(2));
  return w + '::' + norm.text + (/\d$/.test(norm.text) ? ' ::' : '::');
}

export function emptyVisualTraits() {
  var o = {};
  for (var i = 0; i < VISUAL_TRAIT_FIELDS.length; i++) { o[VISUAL_TRAIT_FIELDS[i].key] = []; }
  return o;
}

export function normalizeVisualTraits(raw) {
  var out = emptyVisualTraits();
  if (!raw || typeof raw !== 'object') { return out; }
  for (var i = 0; i < VISUAL_TRAIT_FIELDS.length; i++) {
    var k = VISUAL_TRAIT_FIELDS[i].key;
    out[k] = normalizeTagList(raw[k]);
  }
  return out;
}

export function emptyOutfitParts() {
  var o = {};
  for (var i = 0; i < OUTFIT_PART_FIELDS.length; i++) { o[OUTFIT_PART_FIELDS[i].key] = []; }
  return o;
}

export function normalizeOutfitRecord(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') { return null; }
  var id = tcTrim(raw.id || fallbackId || ('outfit-' + Date.now().toString(36)));
  if (!id) { return null; }
  var parts = emptyOutfitParts();
  var srcParts = (raw.parts && typeof raw.parts === 'object') ? raw.parts : {};
  for (var i = 0; i < OUTFIT_PART_FIELDS.length; i++) {
    var k = OUTFIT_PART_FIELDS[i].key;
    parts[k] = normalizeTagList(srcParts[k]);
  }
  /* 兼容旧平铺 tags 字符串 */
  if (raw.tags && !Object.keys(parts).some(function (pk) { return parts[pk].length > 0; })) {
    parts.extra = normalizeTagList(raw.tags);
  }
  return {
    id: id,
    name: tcTrim(raw.name) || '未命名衣服',
    folder: tcTrim(raw.folder || ''),
    builtin: !!raw.builtin,
    userEdited: !!raw.userEdited,
    parts: parts,
    prose: normalizeProseList(raw.prose),
    uc: normalizeTagList(raw.uc)
  };
}

var VISUAL_CHAR_NARR_KEYS = ['role', 'tier', 'availability', 'faction', 'gender', 'age', 'appearance', 'background', 'publicPersona', 'attire', 'condition', 'mood', 'action', 'motivation', 'plan'];
var CHAT_NARR_EXTRA_KEYS = ['aliases', 'present', 'location', 'personality', 'intimacy', 'relations', 'knowledge', 'secrets', 'memories'];

function tcParseJsonLoose(jsonText) {
  var cleaned = typeof jsonText === 'string' ? jsonText.replace(/^\uFEFF/, '').trim() : jsonText;
  if (typeof cleaned !== 'string') { return cleaned; }
  try {
    return JSON.parse(cleaned);
  } catch (e1) {
    var repaired = cleaned
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2018\u2019]/g, "'");
    return JSON.parse(repaired);
  }
}

function tcCloneValue(v) {
  if (v === null || v === undefined || typeof v !== 'object') { return v; }
  try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
}

function tcPickNarrExtra(src) {
  if (!src || typeof src !== 'object') { return null; }
  var out = {}, has = false;
  for (var i = 0; i < CHAT_NARR_EXTRA_KEYS.length; i++) {
    var k = CHAT_NARR_EXTRA_KEYS[i];
    if (!Object.prototype.hasOwnProperty.call(src, k)) { continue; }
    var v = src[k];
    if (v === undefined || v === null || v === '') { continue; }
    if (Array.isArray(v) && !v.length) { continue; }
    if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) { continue; }
    out[k] = tcCloneValue(v);
    has = true;
  }
  return has ? out : null;
}

function tcHasAnyOwn(obj, keys) {
  if (!obj || typeof obj !== 'object') { return false; }
  for (var i = 0; i < keys.length; i++) {
    if (Object.prototype.hasOwnProperty.call(obj, keys[i])) { return true; }
  }
  return false;
}

function tcHasNonEmpty(v) {
  if (v === undefined || v === null) { return false; }
  if (typeof v === 'string') { return !!v.trim(); }
  if (Array.isArray(v)) { return v.length > 0; }
  if (typeof v === 'object') { return Object.keys(v).length > 0; }
  return true;
}

function tcFlattenCharInput(raw, fallbackId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { return null; }
  var isSolveWrap = (raw.visual && typeof raw.visual === 'object' && !Array.isArray(raw.visual))
    || (raw.narrative && typeof raw.narrative === 'object' && !Array.isArray(raw.narrative));
  var src = {};
  var extra = null;
  if (isSolveWrap) {
    var v = (raw.visual && typeof raw.visual === 'object' && !Array.isArray(raw.visual)) ? raw.visual : {};
    var n = (raw.narrative && typeof raw.narrative === 'object' && !Array.isArray(raw.narrative)) ? raw.narrative : {};
    Object.assign(src, v);
    if (raw.id !== undefined && raw.id !== null && String(raw.id).trim()) { src.id = raw.id; }
    else if (v.id !== undefined && v.id !== null && String(v.id).trim()) { src.id = v.id; }
    if (typeof n.name === 'string' && n.name.trim()) { src.name = n.name; }
    for (var ni = 0; ni < VISUAL_CHAR_NARR_KEYS.length; ni++) {
      var nk = VISUAL_CHAR_NARR_KEYS[ni];
      if (typeof n[nk] === 'string' && (tcTrim(n[nk]) || typeof src[nk] !== 'string')) {
        src[nk] = n[nk];
      }
    }
    extra = tcPickNarrExtra(n);
    if (!extra && v.narrativeExtra) { extra = tcPickNarrExtra(v.narrativeExtra); }
  } else {
    Object.assign(src, raw);
    var isLegacyTsp = (typeof raw.nameTrigger === 'string' && raw.nameTrigger.trim())
      || (!raw.traits && (raw.fandom || raw.hair || raw.clothes || raw.pants));
    if (isLegacyTsp) {
      if (!tcTrim(src.name) && tcTrim(raw.nameTrigger)) { src.name = raw.nameTrigger; }
      if (!tcTrim(src.nameTag) && tcTrim(raw.nameTrigger)) { src.nameTag = raw.nameTrigger; }
      if (!tcTrim(src.base)) {
        src.base = [raw.fandom, raw.hair, raw.body].map(tcTrim).filter(Boolean).join(', ');
      }
      if (!tcTrim(src.wardrobe)) {
        src.wardrobe = [raw.clothes, raw.pants].map(tcTrim).filter(Boolean).join(', ');
      }
    }
    extra = tcPickNarrExtra(raw.narrativeExtra) || tcPickNarrExtra(raw);
  }
  var meaningful = tcHasNonEmpty(src.name) || tcHasNonEmpty(src.nameTag)
    || tcHasNonEmpty(src.traits) || tcHasNonEmpty(src.prose) || tcHasNonEmpty(src.role)
    || tcHasNonEmpty(src.appearance) || tcHasNonEmpty(src.personality)
    || tcHasNonEmpty(raw.nameTrigger) || isSolveWrap;
  if (!meaningful) { return null; }
  if (extra) { src.narrativeExtra = extra; }
  var norm = normalizeVisualChar(src, src.id || fallbackId);
  if (!norm) { return null; }
  norm.builtin = false;
  norm.userEdited = false;
  return norm;
}

export function normalizeVisualChar(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') { return null; }
  var traits = normalizeVisualTraits(raw.traits);
  var hasTraits = Object.keys(traits).some(function (k) { return traits[k].length > 0; });
  if (!hasTraits && typeof raw.base === 'string' && tcTrim(raw.base)) {
    traits.extra = normalizeTagList(raw.base);
  }
  var rawNameTag = tcTrim(raw.nameTag || '');
  var rawCopyright = tcTrim(raw.copyright || '');
  var isFandom = raw.kind === 'fandom' || !!rawCopyright || (!!rawNameTag && /\([^)]+\)/.test(rawNameTag));
  var normFandomTag = function (s) { return tcTrim(s).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim(); };
  var ovRaw = raw.outfitOverride && typeof raw.outfitOverride === 'object' ? raw.outfitOverride : {};
  var out = {
    id: tcTrim(raw.id || fallbackId || ''),
    builtin: !!raw.builtin,
    userEdited: !!raw.userEdited,
    kind: isFandom ? 'fandom' : 'oc',
    name: tcTrim(raw.name || fallbackId || '未命名角色'),
    folder: tcTrim(raw.folder || ''),
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map(tcTrim).filter(Boolean)
      : (typeof raw.aliases === 'string' ? raw.aliases.split(/[,，]/).map(tcTrim).filter(Boolean) : []),
    nameTag: isFandom ? normFandomTag(rawNameTag) : rawNameTag,
    copyright: isFandom ? normFandomTag(rawCopyright) : rawCopyright,
    useDefaultOutfit: !!raw.useDefaultOutfit,
    traits: traits,
    prose: normalizeProseList(raw.prose),
    activeOutfitId: tcTrim(raw.activeOutfitId || ''),
    outfitOverride: {
      add: normalizeTagList(ovRaw.add),
      remove: normalizeTagList(ovRaw.remove)
    },
    defaultUc: normalizeTagList(raw.defaultUc)
  };
  for (var ni = 0; ni < VISUAL_CHAR_NARR_KEYS.length; ni++) {
    var nk = VISUAL_CHAR_NARR_KEYS[ni];
    if (typeof raw[nk] === 'string') { out[nk] = tcTrim(raw[nk]); }
  }
  var nExtra = tcPickNarrExtra(raw.narrativeExtra);
  if (nExtra) { out.narrativeExtra = nExtra; }
  return out;
}

export function parseCharactersImport(jsonText) {
  var parsed = tcParseJsonLoose(jsonText);
  var rawList;
  var charKeys = ['name', 'nameTrigger', 'nameTag', 'traits', 'prose', 'base', 'role', 'appearanceText', 'personality', 'visual', 'narrative'];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.characters)) {
    rawList = parsed.characters;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.charTemplates)) {
    rawList = parsed.charTemplates;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
    rawList = parsed.items;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) {
    rawList = parsed.data;
  } else if (parsed && typeof parsed === 'object'
    && !(parsed.format === 'kami-outfits-v1' || (Array.isArray(parsed.outfits) && !tcHasAnyOwn(parsed, charKeys)))
    && tcHasAnyOwn(parsed, charKeys)) {
    rawList = [parsed];
  } else {
    throw new Error('格式不支持：应为角色数组、{ "characters": [...] } 或单个角色对象');
  }
  var out = [], usedIds = Object.create(null);
  for (var i = 0; i < rawList.length; i++) {
    var rec = tcFlattenCharInput(rawList[i], 'char-imp-' + (i + 1));
    if (!rec) { continue; }
    var baseId = tcTrim(rec.id) || ('char-imp-' + (out.length + 1));
    var uid = baseId, seq = 2;
    while (usedIds[uid]) { uid = baseId + '-' + (seq++); }
    usedIds[uid] = 1;
    rec.id = uid;
    out.push(rec);
  }
  if (!out.length) { throw new Error('文件中没有有效的角色数据'); }
  return out;
}

export function exportCharactersData(items) {
  var list = Array.isArray(items) ? items : [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var rec = tcFlattenCharInput(list[i], 'char-' + (i + 1));
    if (!rec) { continue; }
    delete rec.userEdited;
    rec.builtin = false;
    if (!rec.base) { delete rec.base; }
    if (!rec.wardrobe) { delete rec.wardrobe; }
    if (!rec.outfits || !Object.keys(rec.outfits).length) { delete rec.outfits; }
    out.push(rec);
  }
  return {
    format: 'kami-characters-v1',
    exportedAt: new Date().toISOString(),
    characters: out
  };
}

function tcIsOutfitLike(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { return false; }
  return tcHasAnyOwn(obj, ['name', 'parts', 'prose', 'uc', 'tags']);
}

export function parseOutfitsImport(jsonText) {
  var parsed = tcParseJsonLoose(jsonText);
  var rawEntries = [];
  var outfitKeys = ['name', 'parts', 'prose', 'uc', 'tags'];
  if (Array.isArray(parsed)) {
    for (var ai = 0; ai < parsed.length; ai++) { rawEntries.push({ row: parsed[ai], fallbackId: 'outfit-imp-' + (ai + 1) }); }
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.outfits)) {
    for (var oi = 0; oi < parsed.outfits.length; oi++) { rawEntries.push({ row: parsed.outfits[oi], fallbackId: 'outfit-imp-' + (oi + 1) }); }
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.outfitTemplates)) {
    for (var ti = 0; ti < parsed.outfitTemplates.length; ti++) { rawEntries.push({ row: parsed.outfitTemplates[ti], fallbackId: 'outfit-imp-' + (ti + 1) }); }
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
    for (var ii = 0; ii < parsed.items.length; ii++) { rawEntries.push({ row: parsed.items[ii], fallbackId: 'outfit-imp-' + (ii + 1) }); }
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) {
    for (var di = 0; di < parsed.data.length; di++) { rawEntries.push({ row: parsed.data[di], fallbackId: 'outfit-imp-' + (di + 1) }); }
  } else if (parsed && typeof parsed === 'object'
    && !(parsed.format === 'kami-characters-v1' || (Array.isArray(parsed.characters) && !tcHasAnyOwn(parsed, ['parts', 'tags'])))) {
    if (tcHasAnyOwn(parsed, outfitKeys) && !Array.isArray(parsed.characters)) {
      rawEntries.push({ row: parsed, fallbackId: 'outfit-imp-1' });
    } else {
      var mkeys = Object.keys(parsed);
      var allOutfitMap = mkeys.length > 0 && mkeys.every(function (k) {
        return k !== 'format' && k !== 'exportedAt' && tcIsOutfitLike(parsed[k]);
      });
      if (allOutfitMap) {
        for (var mi = 0; mi < mkeys.length; mi++) {
          var mk = mkeys[mi];
          var mv = parsed[mk];
          rawEntries.push({ row: Object.assign({ id: mk }, mv), fallbackId: mk });
        }
      } else {
        throw new Error('格式不支持：应为衣服数组、{ "outfits": [...] } 或单个衣服对象');
      }
    }
  } else {
    throw new Error('格式不支持：应为衣服数组、{ "outfits": [...] } 或单个衣服对象');
  }
  var out = [], usedIds = Object.create(null);
  for (var i = 0; i < rawEntries.length; i++) {
    var entry = rawEntries[i];
    var row = entry.row;
    if (!row || typeof row !== 'object' || Array.isArray(row)) { continue; }
    var meaningful = tcHasNonEmpty(row.name) || tcHasNonEmpty(row.parts) || tcHasNonEmpty(row.prose) || tcHasNonEmpty(row.uc) || tcHasNonEmpty(row.tags);
    if (!meaningful) { continue; }
    var rec = normalizeOutfitRecord(row, entry.fallbackId);
    if (!rec) { continue; }
    rec.builtin = false;
    rec.userEdited = false;
    var baseId = tcTrim(rec.id) || ('outfit-imp-' + (out.length + 1));
    var uid = baseId, seq = 2;
    while (usedIds[uid]) { uid = baseId + '-' + (seq++); }
    usedIds[uid] = 1;
    rec.id = uid;
    out.push(rec);
  }
  if (!out.length) { throw new Error('文件中没有有效的衣服数据'); }
  return out;
}

export function exportOutfitsData(items) {
  var list = [];
  if (Array.isArray(items)) {
    for (var i = 0; i < items.length; i++) {
      if (items[i] && typeof items[i] === 'object') { list.push({ row: items[i], fallbackId: 'outfit-' + (i + 1) }); }
    }
  } else if (items && typeof items === 'object') {
    var keys = Object.keys(items);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      if (items[k] && typeof items[k] === 'object') { list.push({ row: Object.assign({ id: k }, items[k]), fallbackId: k }); }
    }
  }
  var out = [];
  for (var m = 0; m < list.length; m++) {
    var rec = normalizeOutfitRecord(list[m].row, list[m].fallbackId);
    if (!rec) { continue; }
    delete rec.userEdited;
    rec.builtin = false;
    out.push(rec);
  }
  return {
    format: 'kami-outfits-v1',
    exportedAt: new Date().toISOString(),
    outfits: out
  };
}

/* RFC-4180 安全 CSV 解析（支持 BOM、引号包裹逗号、双引号转义） */
export function parseDanbooruCsv(csvText, expectedCategory) {
  var src = String(csvText === undefined || csvText === null ? '' : csvText);
  if (src.charCodeAt(0) === 0xFEFF) { src = src.slice(1); }
  var rows = [];
  var len = src.length;
  var i = 0;
  var isFirst = true;
  while (i < len) {
    var fields = [];
    var cur = '';
    var inQuote = false;
    while (i < len) {
      var ch = src.charAt(i);
      if (inQuote) {
        if (ch === '"') {
          if (i + 1 < len && src.charAt(i + 1) === '"') { cur += '"'; i += 2; continue; }
          inQuote = false; i++; continue;
        }
        cur += ch; i++; continue;
      }
      if (ch === '"') { inQuote = true; i++; continue; }
      if (ch === ',') { fields.push(cur); cur = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { i++; break; }
      cur += ch; i++;
    }
    fields.push(cur);
    if (isFirst) {
      isFirst = false;
      if (fields[0] && fields[0].toLowerCase() === 'tag') { continue; }
    }
    var rawTag = tcTrim(fields[0]);
    if (!rawTag) { continue; }
    var cat = fields[1] !== undefined ? Number(fields[1]) : NaN;
    if (typeof expectedCategory === 'number' && Number.isFinite(cat) && cat !== expectedCategory) { continue; }
    var tag = rawTag.replace(/_/g, ' ');
    var aliases = tcTrim(fields[2]);
    var zh = tcTrim(fields[3]);
    var countNum = Number(fields[4]);
    var notes = tcTrim(fields[5]);
    /* 紧凑元组存储减少 IndexedDB 体积与序列化开销：[tag, zh, aliases, count, notes] */
    rows.push([tag, zh, aliases, Number.isFinite(countNum) ? countNum : 0, notes]);
  }
  return rows;
}

export function parseCustomDictText(text, kind) {
  var s = tcTrim(text);
  if (s.charCodeAt(0) === 0xFEFF) { s = s.slice(1); }
  if (!s) { return []; }
  if (s.charAt(0) === '[' || s.charAt(0) === '{') {
    var parsed = JSON.parse(s);
    var arr = Array.isArray(parsed) ? parsed : (parsed.entries || parsed.tags || parsed.data || []);
    if (Array.isArray(arr)) {
      return arr.map(function (it) {
        if (Array.isArray(it)) {
          return [tcTrim(it[0]).replace(/_/g, ' '), tcTrim(it[1]), tcTrim(it[2]), Number(it[3]) || 0, tcTrim(it[4])];
        }
        if (it && typeof it === 'object') {
          var t = tcTrim(it.tag || it.value || it.en || it.name).replace(/_/g, ' ');
          var z = tcTrim(it.zh || it.cn || it.translate || it.label);
          var al = Array.isArray(it.aliases) ? it.aliases.join('|') : tcTrim(it.aliases || '');
          return t ? [t, z, al, Number(it.count) || 0, tcTrim(it.notes || '')] : null;
        }
        return null;
      }).filter(Boolean);
    }
    var out = [];
    var keys = Object.keys(parsed);
    for (var i = 0; i < keys.length; i++) {
      var val = parsed[keys[i]];
      if (typeof val === 'string') { out.push([keys[i].replace(/_/g, ' '), tcTrim(val), '', 0, '']); }
    }
    return out;
  }
  var expCat = kind === 'character' ? 4 : (kind === 'copyright' ? 3 : 0);
  return parseDanbooruCsv(s, expCat);
}

function extractCopyrightFromCharTag(tag) {
  var m = /\(([^()]+)\)\s*$/.exec(tag);
  if (!m) { return ''; }
  var inner = tcTrim(m[1]);
  if (/^(cosplay|series)$/i.test(inner)) { return ''; }
  return inner;
}

export function createKamiTagCatalogService(env) {
  env = env || {};
  var db = env.db || null;
  var host = env.host || (typeof window !== 'undefined' ? window : globalThis);
  var fetcher = env.fetcher || function (u, o) { return (host && host.fetch ? host.fetch(u, o) : fetch(u, o)); };
  var onChanged = typeof env.onChanged === 'function' ? env.onChanged : function () { };

  /* 内存索引：内置精选优先 + 远程缓存覆盖/补充 */
  var builtinZh = Object.create(null);     // key -> { zh, notes, count, category }
  var remoteZh = Object.create(null);      // key -> { zh, notes, count }
  var generalEntries = [];                 // remote general tuples
  var characterEntries = [];               // remote character tuples
  var copyrightEntries = [];               // remote copyright tuples
  var copyrightMap = Object.create(null);  // normKey -> { tag, zh, aliases, count }
  var copyrightByZh = Object.create(null); // normZh -> { tag, zh, count }
  var copyrightByAlias = Object.create(null); // normAlias -> { tag, zh, count }
  var metaMap = Object.create(null);       // kind -> { etag, updatedAt, source, count }
  var syncing = Object.create(null);       // kind -> bool
  var hydrated = false;
  var dirtyKinds = Object.create(null);    // 导入/同步过的词库，避免迟到的启动读取覆盖新数据
  /* 预计算小写检索字段与限量结果缓存：输入联想不再为每个词条反复分配小写字符串。 */
  var builtinSearchIndex = [];
  var builtinFandomIndex = [];
  var generalIndex = [], generalByCount = [];
  var characterIndex = [], characterByCount = [];
  var copyrightIndex = [];
  var fandomRecords = [];
  var fandomExactMap = Object.create(null);
  var fandomByCopyright = Object.create(null);
  var BUILTIN_COPYRIGHT_ALIASES = [
    ['刀剑神域', 'sword art online'], ['sao', 'sword art online'], ['ggo', 'sword art online'], ['alo', 'sword art online'],
    ['星穹铁道', 'honkai: star rail'], ['星铁', 'honkai: star rail'], ['hsr', 'honkai: star rail'],
    ['崩坏3', 'honkai impact 3rd'], ['honkai impact', 'honkai impact 3rd'],
    ['蔚蓝档案', 'blue archive'], ['碧蓝档案', 'blue archive'],
    ['原神', 'genshin impact'],
    ['明日方舟', 'arknights'],
    ['鸣潮', 'wuthering waves'],
    ['东方project', 'touhou'],
    ['葬送的芙莉莲', 'sousou no frieren'],
    ['间谍过家家', 'spy x family'],
    ['电锯人', 'chainsaw man'], ['链锯人', 'chainsaw man'],
    ['新世纪福音战士', 'neon genesis evangelion'],
    ['尼尔', 'nier:automata'],
    ['最终幻想7', 'final fantasy vii'], ['ff7', 'final fantasy vii'],
    ['ff14', 'final fantasy xiv'], ['ffxiv', 'final fantasy xiv'],
    ['kancolle', 'kantai collection'], ['舰娘', 'kantai collection'],
    ['re:zero', 're:zero kara hajimeru isekai seikatsu'],
    ['madoka', 'mahou shoujo madoka magica'],
    ['danganronpa', 'danganronpa (series)'], ['弹丸论破', 'danganronpa (series)'],
    ['super mario', 'mario (series)'], ['马力欧', 'mario (series)'], ['马里奥', 'mario (series)'],
    ['sonic', 'sonic (series)'], ['索尼克', 'sonic (series)'],
    ['love live', 'love live!'],
    ['fgo', 'fate (series)'], ['fate', 'fate (series)']
  ];
  var TC_NON_CP_PAREN_RE = /^(cosplay|series|male|female|ghost|young|adult|old|child|kid|alter|lily|santa|summer|swimsuit|bunny|maid|bride|idol|magical girl|school uniform|casual|dress|armor|suit|uniform|form|mode|ver\.?.*|\d+(st|nd|rd|th)\s+costume|costume|outfit|skin|default|original|sv|utau|synthv|cevio|voicepeak|append|dark|light|evil|shadow|clone|robot|mecha|chibi|mini|pet|familiar|spirit|true form|human|humanoid|dragon|cat|fox|wolf|dog|horse|vampire|demon|angel|elf|witch|knight|princess|queen|king|empress|emperor|general|captain|doctor|nurse|teacher|student|pilot|race queen|cheerleader|kimono|yukata|qipao|cheongsam|chinese dress|wedding|halloween|christmas|new year|valentine|easter|spring|autumn|winter|artist|character|oc)$/i;
  var TC_NOTE_COPYRIGHT_PATTERNS = [
    [/\bhololive\b|ホロライブ/i, 'hololive'],
    [/\bnijisanji\b|彩虹社|にじさんじ/i, 'nijisanji'],
    [/\bvocaloid\b|synthesizer v|utau|cevio|voicepeak/i, 'vocaloid'],
    [/\bvshojo\b/i, 'vshojo'],
    [/\bphase connect\b/i, 'phase connect'],
    [/宝可梦|口袋妖怪|pok[eé]mon/i, 'pokemon'],
    [/舰队collection|舰娘|kancolle/i, 'kantai collection'],
    [/三丽鸥|sanrio/i, 'sanrio'],
    [/偶像大师|idolmaster/i, 'idolmaster'],
    [/赛马娘|umamusume/i, 'umamusume'],
    [/love\s*live/i, 'love live!'],
    [/弹丸论破|danganronpa/i, 'danganronpa (series)'],
    [/马力欧|马里奥|super mario/i, 'mario (series)'],
    [/索尼克|sonic the hedgehog/i, 'sonic (series)'],
    [/东方project/i, 'touhou'],
    [/fate\/grand order|\bfgo\b/i, 'fate/grand order'],
    [/原神/i, 'genshin impact'],
    [/星穹铁道/i, 'honkai: star rail'],
    [/崩坏3/i, 'honkai impact 3rd'],
    [/绝区零/i, 'zenless zone zero'],
    [/蔚蓝档案|碧蓝档案/i, 'blue archive'],
    [/明日方舟/i, 'arknights'],
    [/鸣潮/i, 'wuthering waves'],
    [/碧蓝航线/i, 'azur lane'],
    [/碧蓝幻想/i, 'granblue fantasy'],
    [/刀剑神域/i, 'sword art online']
  ];
  function tcPutBestCp(map, key, info) {
    if (!key || !info) { return; }
    var prev = map[key];
    if (!prev || (info.count || 0) > (prev.count || 0)) { map[key] = info; }
  }
  function lookupCopyrightInfo(raw) {
    var k = normalizeTagKey(raw);
    if (!k) { return null; }
    var hit = copyrightMap[k] || copyrightByZh[k] || copyrightByAlias[k] || null;
    if (!hit && /系列$/.test(k) && k.length >= 4) {
      var trimmed = k.slice(0, -2);
      hit = copyrightByZh[trimmed] || copyrightByAlias[trimmed] || null;
    }
    return hit;
  }
  var TC_CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
  function tcEscRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function tcHasAsciiWord(hay, term) {
    if (!hay || !term) { return false; }
    try { return new RegExp('(?:^|[^a-z0-9])' + tcEscRe(term) + '(?:$|[^a-z0-9])', 'i').test(hay); }
    catch (e) { return hay.indexOf(term) >= 0; }
  }
  function tcIsHintTokenValid(k) {
    if (!k) { return false; }
    return TC_CJK_RE.test(k) ? k.length >= 2 : (k.length >= 3 || k === '2b');
  }
  function tcBaseNameOfTag(tag) {
    return tcTrim(String(tag || '').replace(/\s*\([^)]*\)\s*$/, '')).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function tcPushExact(key, rec) {
    if (!tcIsHintTokenValid(key)) { return; }
    var arr = fandomExactMap[key];
    if (!arr) { fandomExactMap[key] = [rec]; return; }
    for (var i = 0; i < arr.length; i++) { if (arr[i].key === rec.key) { return; } }
    arr.push(rec);
  }
  var searchCache = new Map();
  var fandomCache = new Map();
  var copyrightCache = new Map();
  var SEARCH_CACHE_LIMIT = 96;

  /* 预填内置精选索引 */
  for (var ci = 0; ci < BUILTIN_TAG_CATEGORIES.length; ci++) {
    var cat = BUILTIN_TAG_CATEGORIES[ci];
    for (var ti = 0; ti < cat.tags.length; ti++) {
      var tup = cat.tags[ti];
      var key = normalizeTagKey(tup[0]);
      if (key && !builtinZh[key]) {
        builtinZh[key] = { zh: tup[1], aliases: tup[2] || '', notes: '', count: 0, category: cat.id };
      }
      builtinSearchIndex.push({
        tag: tup[0], zh: tup[1] || '', aliases: tup[2] || '', category: cat.id, key: key,
        lt: String(tup[0] || '').toLowerCase(), lz: String(tup[1] || '').toLowerCase(), la: String(tup[2] || '').toLowerCase()
      });
    }
  }
  for (var fi = 0; fi < BUILTIN_FANDOM_CHARS.length; fi++) {
    var fc = BUILTIN_FANDOM_CHARS[fi];
    var fk = normalizeTagKey(fc.tag);
    if (fk && !builtinZh[fk]) { builtinZh[fk] = { zh: fc.zh, aliases: (fc.aliases || []).join('|'), notes: fc.notes || '', count: 0, category: 'character' }; }
    var ck = normalizeTagKey(fc.copyright);
    if (ck && !copyrightMap[ck]) { copyrightMap[ck] = { tag: fc.copyright, zh: fc.copyrightZh || '' }; }
    builtinFandomIndex.push({
      raw: fc, key: normalizeTagKey(fc.tag),
      lt: String(fc.tag || '').toLowerCase(), lz: String(fc.zh || '').toLowerCase(),
      la: ((fc.aliases || []).join('|') + '|' + fc.copyright + '|' + (fc.copyrightZh || '')).toLowerCase()
    });
  }
  rebuildCopyrightMap();
  rebuildSearchIndexes();

  function cacheGet(cache, key) { return cache.get(key); }
  function cacheSet(cache, key, value) {
    if (cache.size >= SEARCH_CACHE_LIMIT) {
      var oldest = cache.keys().next();
      if (!oldest.done) { cache.delete(oldest.value); }
    }
    cache.set(key, value);
  }
  function rebuildRemoteZh() {
    remoteZh = Object.create(null);
    for (var i = 0; i < generalEntries.length; i++) {
      var r = generalEntries[i];
      var k = normalizeTagKey(r[0]);
      if (k && r[1]) { remoteZh[k] = { zh: r[1], notes: r[4] || '', count: r[3] || 0 }; }
    }
    for (var j = 0; j < characterEntries.length; j++) {
      var cr = characterEntries[j];
      var ck2 = normalizeTagKey(cr[0]);
      if (ck2 && cr[1] && !remoteZh[ck2]) { remoteZh[ck2] = { zh: cr[1], notes: cr[4] || '', count: cr[3] || 0 }; }
    }
  }
  function rebuildCopyrightMap() {
    copyrightMap = Object.create(null);
    copyrightByZh = Object.create(null);
    copyrightByAlias = Object.create(null);
    for (var fi = 0; fi < BUILTIN_FANDOM_CHARS.length; fi++) {
      var fc = BUILTIN_FANDOM_CHARS[fi];
      var fk = normalizeTagKey(fc.copyright);
      if (fk && !copyrightMap[fk]) {
        var bInfo = { tag: fc.copyright, zh: fc.copyrightZh || '', aliases: '', count: 0 };
        copyrightMap[fk] = bInfo;
        var bzk = normalizeTagKey(bInfo.zh);
        if (bzk) {
          tcPutBestCp(copyrightByZh, bzk, bInfo);
          if (/系列$/.test(bzk) && bzk.length >= 4) { tcPutBestCp(copyrightByZh, bzk.slice(0, -2), bInfo); }
        }
      }
    }
    for (var m = 0; m < copyrightEntries.length; m++) {
      var pr = copyrightEntries[m];
      var pk = normalizeTagKey(pr[0]);
      if (!pk) { continue; }
      var cZh = pr[1] || '';
      var cAliases = typeof pr[2] === 'string' ? pr[2] : '';
      var cCount = Number(pr[3]) || 0;
      var cInfo = { tag: pr[0], zh: cZh, aliases: cAliases, count: cCount };
      copyrightMap[pk] = cInfo;
      var czk = normalizeTagKey(cZh);
      if (czk) {
        tcPutBestCp(copyrightByZh, czk, cInfo);
        if (/系列$/.test(czk) && czk.length >= 4) { tcPutBestCp(copyrightByZh, czk.slice(0, -2), cInfo); }
      }
      if (cAliases) {
        var alParts = cAliases.split('|');
        for (var ai = 0; ai < alParts.length; ai++) {
          var ak = normalizeTagKey(alParts[ai]);
          if (ak) { tcPutBestCp(copyrightByAlias, ak, cInfo); }
        }
      }
    }
    for (var bi = 0; bi < BUILTIN_COPYRIGHT_ALIASES.length; bi++) {
      var pair = BUILTIN_COPYRIGHT_ALIASES[bi];
      var bAk = normalizeTagKey(pair[0]);
      var bTk = normalizeTagKey(pair[1]);
      var target = copyrightMap[bTk];
      if (!target && bAk) { continue; }
      if (bAk && !copyrightByAlias[bAk]) { copyrightByAlias[bAk] = target; }
    }
  }
  function rebuildSearchIndexes() {
    rebuildRemoteZh();
    generalIndex = []; generalByCount = [];
    for (var i = 0; i < generalEntries.length; i++) {
      var r = generalEntries[i];
      generalIndex.push({
        tag: r[0], zh: r[1] || '', aliases: r[2] || '', notes: r[4] || '', count: r[3] || 0,
        key: normalizeTagKey(r[0]),
        lt: String(r[0] || '').toLowerCase(), lz: String(r[1] || '').toLowerCase(), la: String(r[2] || '').toLowerCase()
      });
    }
    generalByCount = generalIndex.slice().sort(function (a, b) { return b.count - a.count; });

    /* 预建无括号基础角色 -> 标准作品映射（Pass 1 用内置角色预填，再填远程无括号角色） */
    var baseCpMap = Object.create(null);
    for (var bci = 0; bci < BUILTIN_FANDOM_CHARS.length; bci++) {
      var bfcItem = BUILTIN_FANDOM_CHARS[bci];
      var bfcTag = tcTrim(bfcItem.tag || '').toLowerCase();
      if (bfcTag && !/\([^()]+\)\s*$/.test(bfcTag) && bfcItem.copyright) {
        var bfcCpInfo = copyrightMap[normalizeTagKey(bfcItem.copyright)];
        baseCpMap[normalizeTagKey(bfcTag)] = {
          tag: (bfcCpInfo && bfcCpInfo.tag) || bfcItem.copyright,
          zh: (bfcCpInfo && bfcCpInfo.zh) || bfcItem.copyrightZh || ''
        };
      }
    }

    characterIndex = []; characterByCount = [];
    for (var j = 0; j < characterEntries.length; j++) {
      var cr = characterEntries[j];
      var cTag = String(cr[0] || '');
      var cZh = cr[1] || '';
      var cAliases = cr[2] || '';
      var cNotes = cr[4] || '';
      var cKey = normalizeTagKey(cTag);
      var cLt = cTag.toLowerCase();
      var cHit = null;
      var pm = /\(([^()]+)\)\s*$/.exec(cLt);
      /* 1) 标签末尾括号：先排除形态/性别/服装词，避免误撞鬼/服装类冷门作品别名 */
      if (pm) {
        var pInner = tcTrim(pm[1]);
        if (pInner && !TC_NON_CP_PAREN_RE.test(pInner)) {
          cHit = lookupCopyrightInfo(pInner);
        }
      }
      /* 2) 简介 notes 中的《作品名》 */
      if (!cHit && cNotes && cNotes.indexOf('《') >= 0) {
        var bookMatches = cNotes.match(/《([^《》]+)》/g);
        if (bookMatches) {
          for (var bm = 0; bm < bookMatches.length; bm++) {
            cHit = lookupCopyrightInfo(bookMatches[bm].slice(1, -1));
            if (cHit) { break; }
          }
        }
      }
      /* 3) 中文名末尾的（作品名） */
      if (!cHit && cZh && cZh.indexOf('（') >= 0) {
        var zm = /（([^（）]+)）\s*$/.exec(cZh);
        if (zm) { cHit = lookupCopyrightInfo(zm[1]); }
      }
      /* 4) 别名 aliases 中的括号词 */
      if (!cHit && cAliases && cAliases.indexOf('(') >= 0) {
        var alArr = cAliases.split('|');
        for (var ax = 0; ax < alArr.length; ax++) {
          var am = /\(([^()]+)\)\s*$/.exec(alArr[ax].replace(/_/g, ' '));
          if (am) {
            var aInner = tcTrim(am[1]);
            if (aInner && !TC_NON_CP_PAREN_RE.test(aInner)) {
              cHit = lookupCopyrightInfo(aInner);
              if (cHit) { break; }
            }
          }
        }
      }
      /* 5) 高频无书名号作品关键词 */
      if (!cHit && cNotes) {
        for (var ni = 0; ni < TC_NOTE_COPYRIGHT_PATTERNS.length; ni++) {
          var np = TC_NOTE_COPYRIGHT_PATTERNS[ni];
          if (np[0].test(cNotes)) {
            var npKey = normalizeTagKey(np[1]);
            cHit = copyrightMap[npKey] || { tag: np[1], zh: '' };
            break;
          }
        }
      }
      var cpTag = cHit ? cHit.tag : '';
      var cpZh = cHit ? (cHit.zh || '') : '';
      if (cpTag && !pm && cKey) {
        baseCpMap[cKey] = { tag: cpTag, zh: cpZh };
      }
      characterIndex.push({
        tag: cTag, zh: cZh, aliases: cAliases, notes: cNotes, count: cr[3] || 0,
        key: cKey, lt: cLt, lz: String(cZh).toLowerCase(), la: String(cAliases).toLowerCase(),
        cpTag: cpTag, cpZh: cpZh, laCp: ''
      });
    }
    /* Pass 2：变体/形态角色继承基础角色作品；仍未命中且括号非形态词时向后兼容回退括号原词 */
    for (var j2 = 0; j2 < characterIndex.length; j2++) {
      var ciObj = characterIndex[j2];
      if (!ciObj.cpTag) {
        var stripped = normalizeTagKey(ciObj.lt.replace(/(\s*\([^()]*\))+$/, ''));
        if (stripped && stripped !== ciObj.key && baseCpMap[stripped]) {
          ciObj.cpTag = baseCpMap[stripped].tag;
          ciObj.cpZh = baseCpMap[stripped].zh || '';
        } else {
          var pm2 = /\(([^()]+)\)\s*$/.exec(ciObj.lt);
          if (pm2) {
            var inner2 = tcTrim(pm2[1]);
            if (inner2.length >= 2 && !TC_NON_CP_PAREN_RE.test(inner2)) {
              ciObj.cpTag = inner2;
              var cpFallback = copyrightMap[normalizeTagKey(inner2)];
              ciObj.cpZh = cpFallback ? (cpFallback.zh || '') : '';
            }
          }
        }
      }
      ciObj.laCp = ciObj.la + '|' + String(ciObj.cpTag || '').toLowerCase() + '|' + String(ciObj.cpZh || '').toLowerCase();
    }
    characterByCount = characterIndex.slice().sort(function (a, b) { return b.count - a.count; });
    copyrightIndex = [];
    var keys = Object.keys(copyrightMap);
    for (var ci = 0; ci < keys.length; ci++) {
      var item = copyrightMap[keys[ci]];
      if (!item) { continue; }
      copyrightIndex.push({
        tag: item.tag, zh: item.zh, count: Number(item.count) || 0,
        lt: String(item.tag || '').toLowerCase(),
        lz: String(item.zh || '').toLowerCase(),
        la: String(item.aliases || '').toLowerCase()
      });
    }
    fandomRecords = [];
    fandomExactMap = Object.create(null);
    fandomByCopyright = Object.create(null);
    var recMap = Object.create(null);
    function addFandomRec(rec) {
      if (!rec || !rec.key) { return; }
      var exist = recMap[rec.key];
      if (exist) {
        if (!exist.count && rec.count) { exist.count = rec.count; }
        if (!exist.notes && rec.notes) { exist.notes = rec.notes; }
        if (!exist.copyright && rec.copyright) {
          exist.copyright = rec.copyright;
          exist.copyrightKey = normalizeTagKey(rec.copyright);
        }
        if (rec.aliases && rec.aliases.length) {
          var seenAl = Object.create(null);
          for (var eai = 0; eai < exist.aliases.length; eai++) { seenAl[exist.aliases[eai]] = 1; }
          for (var rai = 0; rai < rec.aliases.length; rai++) {
            var al = rec.aliases[rai];
            if (al && !seenAl[al]) { seenAl[al] = 1; exist.aliases.push(al); }
          }
        }
        return;
      }
      recMap[rec.key] = rec;
      fandomRecords.push(rec);
    }
    for (var bfi = 0; bfi < BUILTIN_FANDOM_CHARS.length; bfi++) {
      var bfc = BUILTIN_FANDOM_CHARS[bfi];
      var bfk = normalizeTagKey(bfc.tag);
      var bcp = tcTrim(bfc.copyright || '').toLowerCase();
      addFandomRec({
        key: bfk, tag: tcTrim(bfc.tag).toLowerCase(), zh: tcTrim(bfc.zh || ''),
        aliases: Array.isArray(bfc.aliases) ? bfc.aliases.map(tcTrim).filter(Boolean) : [],
        copyright: bcp, copyrightKey: normalizeTagKey(bcp),
        notes: tcTrim(bfc.notes || ''), count: 0, builtin: true
      });
    }
    for (var rfi = 0; rfi < characterIndex.length; rfi++) {
      var rfc = characterIndex[rfi];
      var rcp = String(rfc.cpTag || '').toLowerCase();
      addFandomRec({
        key: rfc.key, tag: tcTrim(rfc.tag).toLowerCase(), zh: tcTrim(rfc.zh || ''),
        aliases: rfc.aliases ? rfc.aliases.split(/[|,，]/).map(tcTrim).filter(Boolean) : [],
        copyright: rcp, copyrightKey: normalizeTagKey(rcp),
        notes: tcTrim(rfc.notes || ''), count: Number(rfc.count) || 0, builtin: false
      });
    }
    for (var fri = 0; fri < fandomRecords.length; fri++) {
      var rec = fandomRecords[fri];
      rec.baseName = tcBaseNameOfTag(rec.tag);
      rec.cjkTerms = [];
      var termSeen = Object.create(null);
      function pushCjkTerm(rawTerm) {
        var nk = normalizeTagKey(rawTerm);
        if (!nk || !TC_CJK_RE.test(nk) || nk.length < 2 || termSeen[nk]) { return; }
        termSeen[nk] = 1;
        rec.cjkTerms.push(nk);
      }
      tcPushExact(rec.key, rec);
      tcPushExact(rec.baseName, rec);
      if (rec.zh) {
        var zhNorm = normalizeTagKey(rec.zh);
        tcPushExact(zhNorm, rec);
        pushCjkTerm(rec.zh);
        if (/[·・]/.test(rec.zh)) {
          var zhFirst = normalizeTagKey(rec.zh.split(/[·・]/)[0]);
          if (zhFirst && zhFirst.length >= 2) {
            tcPushExact(zhFirst, rec);
            pushCjkTerm(zhFirst);
          }
        }
      }
      for (var ali = 0; ali < rec.aliases.length; ali++) {
        var alNorm = normalizeTagKey(rec.aliases[ali]);
        tcPushExact(alNorm, rec);
        pushCjkTerm(rec.aliases[ali]);
      }
      if (rec.copyrightKey) {
        if (!fandomByCopyright[rec.copyrightKey]) { fandomByCopyright[rec.copyrightKey] = []; }
        fandomByCopyright[rec.copyrightKey].push(rec);
      }
    }
    var cKeys = Object.keys(fandomByCopyright);
    for (var cki = 0; cki < cKeys.length; cki++) {
      fandomByCopyright[cKeys[cki]].sort(function (a, b) {
        return (b.builtin ? 1 : 0) - (a.builtin ? 1 : 0) || b.count - a.count;
      });
    }
    searchCache.clear(); fandomCache.clear(); copyrightCache.clear();
  }

  function rebuildRemoteIndex(kind, entries) {
    if (kind === 'general') {
      generalEntries = Array.isArray(entries) ? entries : [];
    } else if (kind === 'character') {
      characterEntries = Array.isArray(entries) ? entries : [];
    } else if (kind === 'copyright') {
      copyrightEntries = Array.isArray(entries) ? entries : [];
    }
    if (kind === 'copyright') { rebuildCopyrightMap(); }
    rebuildSearchIndexes();
  }

  async function hydrate() {
    if (!db || hydrated) { return; }
    hydrated = true;
    try {
      var metas = await db.listTagDictMeta();
      for (var i = 0; i < metas.length; i++) {
        metaMap[metas[i].id] = metas[i];
      }
      var kinds = ['general', 'character', 'copyright'];
      /* 三份词库并行读取，全部到齐后只重建一次索引；迟到结果不覆盖已同步/导入的新词库。 */
      var recs = await Promise.all(kinds.map(function (kind) {
        if (!metaMap[kind] || dirtyKinds[kind]) { return Promise.resolve(null); }
        return Promise.resolve(db.getTagDict(kind)).catch(function () { return null; });
      }));
      var changed = false, copyrightLoaded = false;
      for (var k = 0; k < kinds.length; k++) {
        var kind = kinds[k], rec = recs[k];
        if (dirtyKinds[kind]) { continue; }
        if (rec && Array.isArray(rec.entries)) {
          if (kind === 'general') { generalEntries = rec.entries; }
          else if (kind === 'character') { characterEntries = rec.entries; }
          else { copyrightEntries = rec.entries; copyrightLoaded = true; }
          changed = true;
        }
      }
      if (copyrightLoaded) { rebuildCopyrightMap(); }
      if (changed) { rebuildSearchIndexes(); }
      onChanged();
    } catch (e) { }
  }
  hydrate();

  function lookupZh(tag) {
    var k = normalizeTagKey(tag);
    if (!k) { return null; }
    var b = builtinZh[k];
    var r = remoteZh[k];
    if (b && b.zh) {
      return { zh: b.zh, notes: (r && r.notes) || b.notes || '', count: (r && r.count) || 0 };
    }
    if (r && r.zh) {
      return { zh: r.zh, notes: r.notes || '', count: r.count || 0 };
    }
    var cp = copyrightMap[k];
    if (cp && cp.zh) {
      return { zh: cp.zh, notes: '', count: 0 };
    }
    return null;
  }

  function matchScoreLower(lt, lz, la, count, q) {
    if (!q) { return 1 + Math.min(count || 0, 1000000) / 10000000; }
    if (lt === q || lz === q) { return 1000; }
    if (lt.indexOf(q) === 0 || lz.indexOf(q) === 0) { return 500 + Math.min(count || 0, 1000000) / 10000000; }
    if (lt.indexOf(q) >= 0 || lz.indexOf(q) >= 0) { return 200 + Math.min(count || 0, 1000000) / 10000000; }
    if (la && la.indexOf(q) >= 0) { return 100 + Math.min(count || 0, 1000000) / 10000000; }
    return 0;
  }
  function matchScore(tag, zh, aliases, count, q) {
    return matchScoreLower(String(tag || '').toLowerCase(), String(zh || '').toLowerCase(), String(aliases || '').toLowerCase(), count, q);
  }

  function searchTags(query, opts) {
    opts = opts || {};
    var q = tcTrim(query).toLowerCase().replace(/_/g, ' ');
    var catId = opts.category || '';
    var limit = Math.max(1, Math.min(200, Number(opts.limit) || 60));
    var cacheKey = q + '\u0001' + catId + '\u0001' + limit;
    var cached = cacheGet(searchCache, cacheKey);
    if (cached) { return cached; }
    var out = [];
    var seen = Object.create(null);

    /* 1) 内置分类货架 */
    for (var i = 0; i < builtinSearchIndex.length; i++) {
      var bi = builtinSearchIndex[i];
      if (catId && catId !== 'all' && bi.category !== catId) { continue; }
      if (seen[bi.key]) { continue; }
      var sc = matchScoreLower(bi.lt, bi.lz, bi.la, 10000, q);
      if (sc > 0) {
        seen[bi.key] = 1;
        var r = remoteZh[bi.key];
        out.push({ tag: bi.tag, zh: bi.zh, aliases: bi.aliases, category: bi.category, notes: (r && r.notes) || '', count: (r && r.count) || 0, score: sc + (catId === bi.category ? 50 : 0), source: 'builtin' });
      }
    }

    /* 2) 有搜索词或选「全部/远程」时补充远程 3 万+ 通用词库 */
    if (generalEntries.length && (q || catId === 'all' || catId === 'remote')) {
      /* 无搜索词时按热度取前若干条即可，避免每敲一次都全量排序 3 万条 */
      var pool = q ? generalIndex : generalByCount;
      var stopAt = q ? pool.length : Math.max(limit * 3, limit);
      for (var g = 0; g < pool.length && g < stopAt; g++) {
        var gr = pool[g];
        if (seen[gr.key]) { continue; }
        var gsc = matchScoreLower(gr.lt, gr.lz, gr.la, gr.count, q);
        if (gsc > 0) {
          seen[gr.key] = 1;
          out.push({ tag: gr.tag, zh: gr.zh, aliases: gr.aliases, category: 'remote', notes: gr.notes, count: gr.count, score: gsc, source: 'remote' });
          if (!q && out.length >= limit * 3) { break; }
        }
      }
    }

    out.sort(function (a, b) { return b.score - a.score || b.count - a.count; });
    var result = out.slice(0, limit).map(function (x) {
      return { tag: x.tag, zh: x.zh, aliases: x.aliases, category: x.category, notes: x.notes, count: x.count, source: x.source };
    });
    cacheSet(searchCache, cacheKey, result);
    return result;
  }

  function searchFandomCharacters(query, opts) {
    opts = opts || {};
    var q = tcTrim(query).toLowerCase().replace(/_/g, ' ');
    var limit = Math.max(1, Math.min(120, Number(opts.limit) || 40));
    var cacheKey = q + '\u0001' + limit;
    var cached = cacheGet(fandomCache, cacheKey);
    if (cached) { return cached; }
    var out = [];
    var seen = Object.create(null);

    for (var i = 0; i < builtinFandomIndex.length; i++) {
      var bf = builtinFandomIndex[i];
      var bc = bf.raw;
      var bk = bf.key;
      var sc = matchScoreLower(bf.lt, bf.lz, bf.la, 100000, q);
      if (sc > 0) {
        seen[bk] = 1;
        out.push({ tag: bc.tag, zh: bc.zh, aliases: bc.aliases || [], copyright: bc.copyright, copyrightZh: bc.copyrightZh || '', notes: bc.notes || '', count: 0, score: sc + 20, source: 'builtin' });
      }
    }

    if (characterEntries.length) {
      var cpPool = q ? characterIndex : characterByCount;
      var cpStop = q ? cpPool.length : Math.max(limit * 3, limit);
      for (var j = 0; j < cpPool.length && j < cpStop; j++) {
        var r = cpPool[j];
        var rk = r.key;
        if (seen[rk]) { continue; }
        var cpTag = r.cpTag || '';
        var cpZh = r.cpZh || '';
        var rsc = matchScoreLower(r.lt, r.lz, r.laCp || r.la, r.count, q);
        if (rsc > 0) {
          seen[rk] = 1;
          out.push({
            tag: r.tag,
            zh: r.zh,
            aliases: r.aliases ? r.aliases.split('|').filter(Boolean) : [],
            copyright: cpTag,
            copyrightZh: cpZh,
            notes: r.notes,
            count: r.count,
            score: rsc,
            source: 'remote'
          });
          if (!q && out.length >= limit * 3) { break; }
        }
      }
    }

    out.sort(function (a, b) { return b.score - a.score || b.count - a.count; });
    var result = out.slice(0, limit).map(function (x) {
      return { tag: x.tag, zh: x.zh, aliases: x.aliases, copyright: x.copyright, copyrightZh: x.copyrightZh, notes: x.notes, count: x.count, source: x.source };
    });
    cacheSet(fandomCache, cacheKey, result);
    return result;
  }

  function searchCopyrights(query, opts) {
    opts = opts || {};
    var q = tcTrim(query).toLowerCase().replace(/_/g, ' ');
    var limit = Math.max(1, Math.min(80, Number(opts.limit) || 30));
    var cacheKey = q + '\u0001' + limit;
    var cached = cacheGet(copyrightCache, cacheKey);
    if (cached) { return cached; }
    var out = [];
    for (var i = 0; i < copyrightIndex.length; i++) {
      var item = copyrightIndex[i];
      var sc = matchScoreLower(item.lt, item.lz, item.la || '', item.count || 0, q);
      if (sc > 0) {
        out.push({ tag: item.tag, zh: item.zh, count: item.count || 0, score: sc });
      }
    }
    out.sort(function (a, b) { return b.score - a.score || b.count - a.count; });
    var result = out.slice(0, limit).map(function (x) { return { tag: x.tag, zh: x.zh }; });
    cacheSet(copyrightCache, cacheKey, result);
    return result;
  }

  function matchFandomHints(opts) {
    opts = opts || {};
    var limit = Math.max(1, Math.min(16, Math.floor(Number(opts.limit) || 8)));
    var entityNames = Array.isArray(opts.entityNames) ? opts.entityNames : [];
    var contextText = String(opts.contextText || '').slice(0, 16000);
    var combinedLower = (contextText + '\n' + entityNames.join('\n')).toLowerCase().replace(/_/g, ' ');
    if (!tcTrim(combinedLower)) { return []; }

    /* 1) 识别当前作品上下文 */
    var matchedCopyrights = Object.create(null);
    for (var ai = 0; ai < BUILTIN_COPYRIGHT_ALIASES.length; ai++) {
      var pair = BUILTIN_COPYRIGHT_ALIASES[ai];
      var alias = pair[0], cpNorm = normalizeTagKey(pair[1]);
      if (TC_CJK_RE.test(alias)) {
        if (alias.length >= 2 && combinedLower.indexOf(alias) >= 0) { matchedCopyrights[cpNorm] = 1; }
      } else if (alias.length >= 3 && tcHasAsciiWord(combinedLower, alias)) {
        matchedCopyrights[cpNorm] = 1;
      }
    }
    for (var ci = 0; ci < copyrightIndex.length; ci++) {
      var cpItem = copyrightIndex[ci];
      var cpk = normalizeTagKey(cpItem.tag);
      if (!cpk || matchedCopyrights[cpk]) { continue; }
      if (cpItem.lz && TC_CJK_RE.test(cpItem.lz) && cpItem.lz.length >= 2 && combinedLower.indexOf(cpItem.lz) >= 0) {
        matchedCopyrights[cpk] = 1;
      } else if (cpItem.lt && !TC_CJK_RE.test(cpItem.lt) && cpItem.lt.length >= 4 && tcHasAsciiWord(combinedLower, cpItem.lt)) {
        matchedCopyrights[cpk] = 1;
      }
    }

    var hits = Object.create(null);
    var blockedByDisambig = Object.create(null);
    var disambiguatedTerms = Object.create(null);
    function addHit(rec, score) {
      if (!rec || !rec.key) { return; }
      var prev = hits[rec.key];
      if (!prev || score > prev.score) { hits[rec.key] = { rec: rec, score: score }; }
    }

    /* 2) 高信噪比实体名精确查表（作品上下文优先消歧同名角色） */
    var tokenSeen = Object.create(null);
    for (var ei = 0; ei < entityNames.length; ei++) {
      var rawEnt = tcTrim(entityNames[ei]);
      if (!rawEnt) { continue; }
      var parts = [rawEnt].concat(rawEnt.split(/[·・/／、()（）【】\[\]]+/));
      for (var pi = 0; pi < parts.length; pi++) {
        var q = normalizeTagKey(parts[pi]);
        if (!tcIsHintTokenValid(q) || tokenSeen[q]) { continue; }
        tokenSeen[q] = 1;
        var exactList = fandomExactMap[q];
        if (!exactList || !exactList.length) { continue; }
        var hasCpHit = false;
        for (var xi = 0; xi < exactList.length; xi++) {
          if (exactList[xi].copyrightKey && matchedCopyrights[exactList[xi].copyrightKey]) { hasCpHit = true; break; }
        }
        if (hasCpHit) { disambiguatedTerms[q] = 1; }
        for (var xj = 0; xj < exactList.length; xj++) {
          var cand = exactList[xj];
          var cpMatched = !!(cand.copyrightKey && matchedCopyrights[cand.copyrightKey]);
          if (hasCpHit && !cpMatched) { blockedByDisambig[cand.key] = 1; continue; }
          addHit(cand, 1000 + (cpMatched ? 500 : 0) + (cand.builtin ? 100 : 0));
        }
      }
    }

    /* 3) 上下文回退匹配：先扫命中作品桶（前 500 高热角色）并记录已归属词，再扫其余内置精选避免同名误串作品 */
    var scannedKeys = Object.create(null);
    function scanRecForContext(rec, inCpBucket) {
      if (!rec || scannedKeys[rec.key]) { return; }
      scannedKeys[rec.key] = 1;
      var cpMatched = !!(rec.copyrightKey && matchedCopyrights[rec.copyrightKey]);
      if (!cpMatched && blockedByDisambig[rec.key]) { return; }
      var matched = false;
      for (var ti = 0; ti < rec.cjkTerms.length; ti++) {
        var term = rec.cjkTerms[ti];
        if (!cpMatched && disambiguatedTerms[term]) { continue; }
        if (combinedLower.indexOf(term) >= 0) {
          matched = true;
          if (cpMatched) { disambiguatedTerms[term] = 1; }
        }
      }
      if (!matched && inCpBucket && rec.baseName && !TC_CJK_RE.test(rec.baseName) && rec.baseName.length >= 4) {
        matched = tcHasAsciiWord(combinedLower, rec.baseName);
      }
      if (matched) {
        addHit(rec, 300 + (cpMatched ? 500 : 0) + (rec.builtin ? 100 : 0));
      }
    }
    var cpKeys = Object.keys(matchedCopyrights);
    for (var mci = 0; mci < cpKeys.length; mci++) {
      var bucket = fandomByCopyright[cpKeys[mci]];
      if (!bucket) { continue; }
      for (var bi = 0; bi < bucket.length && bi < 500; bi++) {
        scanRecForContext(bucket[bi], true);
      }
    }
    for (var fri = 0; fri < fandomRecords.length; fri++) {
      if (fandomRecords[fri].builtin) { scanRecForContext(fandomRecords[fri], false); }
    }

    var sorted = Object.keys(hits).map(function (k) { return hits[k]; });
    sorted.sort(function (a, b) {
      return b.score - a.score || (b.rec.builtin ? 1 : 0) - (a.rec.builtin ? 1 : 0) || b.rec.count - a.rec.count;
    });
    return sorted.slice(0, limit).map(function (x) {
      return {
        nameTag: x.rec.tag,
        copyright: x.rec.copyright || '',
        zh: x.rec.zh || '',
        notes: x.rec.notes || ''
      };
    });
  }

  async function syncRemoteDict(kind, opts) {
    opts = opts || {};
    if (!REMOTE_TAG_DICT_SOURCES[kind]) { return { ok: false, message: '未知词库类型：' + kind }; }
    if (syncing[kind]) { return { ok: false, message: '正在同步中…' }; }
    syncing[kind] = true;
    onChanged();
    try {
      var urls = (opts.customUrl && tcTrim(opts.customUrl))
        ? [tcTrim(opts.customUrl)].concat(REMOTE_TAG_DICT_SOURCES[kind])
        : REMOTE_TAG_DICT_SOURCES[kind].slice();
      var cached = metaMap[kind] || null;
      var lastErr = '';
      for (var i = 0; i < urls.length; i++) {
        var u = urls[i];
        try {
          if (!opts.force && cached && cached.etag) {
            try {
              var headRes = await fetcher(u, { method: 'HEAD' });
              var headTag = headRes && headRes.ok && headRes.headers && typeof headRes.headers.get === 'function' ? headRes.headers.get('etag') : '';
              if (headTag && headTag === cached.etag) {
                return { ok: true, upToDate: true, count: cached.count, etag: headTag, message: '已是最新版本（' + cached.count + ' 条）' };
              }
            } catch (he) { }
          }
          var res = await fetcher(u, { method: 'GET' });
          if (!res || !res.ok) { lastErr = 'HTTP ' + (res ? res.status : 0); continue; }
          var etag = (res.headers && typeof res.headers.get === 'function' && res.headers.get('etag')) || '';
          if (!opts.force && cached && cached.etag && etag && etag === cached.etag) {
            return { ok: true, upToDate: true, count: cached.count, etag: etag, message: '已是最新版本（' + cached.count + ' 条）' };
          }
          var text = await res.text();
          var entries = parseCustomDictText(text, kind);
          if (!entries.length) { lastErr = '词库内容为空或格式无效'; continue; }
          var rec = { id: kind, etag: etag, updatedAt: Date.now(), source: u, count: entries.length, entries: entries };
          if (db && typeof db.putTagDict === 'function') { await db.putTagDict(rec); }
          metaMap[kind] = { id: kind, etag: etag, updatedAt: rec.updatedAt, source: u, count: entries.length };
          dirtyKinds[kind] = true;
          rebuildRemoteIndex(kind, entries);
          return { ok: true, updated: true, count: entries.length, etag: etag, message: '已更新词库（' + entries.length + ' 条）' };
        } catch (err) {
          lastErr = err && err.message ? err.message : String(err);
        }
      }
      return { ok: false, message: '下载失败：' + (lastErr || '网络异常') };
    } finally {
      syncing[kind] = false;
      onChanged();
    }
  }

  async function loadCustomDict(kind, text) {
    if (!REMOTE_TAG_DICT_SOURCES[kind]) { return { ok: false, message: '未知词库类型' }; }
    try {
      var entries = parseCustomDictText(text, kind);
      if (!entries.length) { return { ok: false, message: '未解析到有效词条' }; }
      var rec = { id: kind, etag: 'local-' + Date.now().toString(36), updatedAt: Date.now(), source: 'local-import', count: entries.length, entries: entries };
      if (db && typeof db.putTagDict === 'function') { await db.putTagDict(rec); }
      metaMap[kind] = { id: kind, etag: rec.etag, updatedAt: rec.updatedAt, source: rec.source, count: entries.length };
      dirtyKinds[kind] = true;
      rebuildRemoteIndex(kind, entries);
      onChanged();
      return { ok: true, count: entries.length, message: '已导入 ' + entries.length + ' 条词条' };
    } catch (e) {
      return { ok: false, message: '解析失败：' + (e && e.message ? e.message : String(e)) };
    }
  }

  async function clearDict(kind) {
    if (db && typeof db.deleteTagDict === 'function') { await db.deleteTagDict(kind); }
    delete metaMap[kind];
    dirtyKinds[kind] = true;
    rebuildRemoteIndex(kind, []);
    onChanged();
    return true;
  }

  function status() {
    var builtinCount = Object.keys(builtinZh).length;
    return {
      builtinCount: builtinCount,
      builtinFandomCount: BUILTIN_FANDOM_CHARS.length,
      dicts: {
        general: Object.assign({ syncing: !!syncing.general }, metaMap.general || { count: 0, updatedAt: 0, etag: '', source: '' }),
        character: Object.assign({ syncing: !!syncing.character }, metaMap.character || { count: 0, updatedAt: 0, etag: '', source: '' }),
        copyright: Object.assign({ syncing: !!syncing.copyright }, metaMap.copyright || { count: 0, updatedAt: 0, etag: '', source: '' })
      }
    };
  }

  return {
    lookupZh: lookupZh,
    parseWeightedTag: parseWeightedTag,
    formatWeightedTag: formatWeightedTag,
    searchTags: searchTags,
    searchFandomCharacters: searchFandomCharacters,
    searchCopyrights: searchCopyrights,
    matchFandomHints: matchFandomHints,
    syncRemoteDict: syncRemoteDict,
    loadCustomDict: loadCustomDict,
    clearDict: clearDict,
    hydrate: hydrate,
    status: status,
    categories: function () { return BUILTIN_TAG_CATEGORIES.map(function (c) { return { id: c.id, label: c.label, count: c.tags.length }; }); },
    traitFields: VISUAL_TRAIT_FIELDS,
    outfitFields: OUTFIT_PART_FIELDS
  };
}
