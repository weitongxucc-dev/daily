// A carrier is scoped to one object, never a singleton per file type.
/**
 * @typedef {{id:number, master:string, label:string, icon:string,
 * exportable:boolean, pinOnOpen:boolean,
 * mount:(root:HTMLElement,context:object)=>void|Promise<void>,
 * captureState:(tab:object)=>object, restoreState:(tab:object,state:object)=>void,
 * focusAnchor:(tab:object,anchor:unknown)=>void}} CarrierDefinition
 */
const mounts = {}
class CarrierRegistry {
  #types = new Map()
  register(def) {
    if (this.#types.has(def.id) || typeof def.mount !== 'function') throw Error('Invalid carrier ' + def.id)
    this.#types.set(def.id, Object.freeze(def))
  }
  get(id) {
    return this.#types.get(id)
  }
}
function snapshot(root) {
  return [...root.querySelectorAll('.scroll,.rail,.tabs,textarea')]
    .filter((n) => n.clientHeight)
    .map((n) => [n, n.scrollTop, n.scrollLeft])
}
function resume(list = []) {
  for (const [n, y, x] of list)
    if (n.isConnected) {
      n.scrollTop = y
      n.scrollLeft = x
    }
}
function createRegistry() {
  const registry = new CarrierRegistry()
  for (const [master, entries] of Object.entries({
    阅读与写作: [
      [1, '工作稿', 'FileText', true],
      [2, '文档阅读', 'BookOpen', true],
      [16, '邮件与附件', 'Mail', true],
      [12, '演示文稿', 'Presentation', true]
    ],
    表格与分析: [
      [3, '表格核对', 'Table2', true],
      [4, '数据分析', 'ChartNoAxesCombined']
    ],
    影像与原音: [
      [14, '视频与录屏', 'Film', true],
      [5, '原音与逐字稿', 'AudioLines', true],
      [13, '图片与截图', 'Image', true],
      [15, '视觉稿对比', 'Columns2']
    ],
    审阅与查证: [
      [7, '版本对比', 'GitCompare'],
      [6, '网页批注', 'Globe', false, true],
      [8, '实时终端', 'Terminal', false, true]
    ],
    协作与交付: [
      [10, '工作项', 'SquareCheck', false, true],
      [9, '旁白追问', 'MessagesSquare', false, true]
    ],
    画布与文件: [
      [11, '流程画布', 'Network', true],
      [17, '文件包', 'Archive', true],
      [18, '图纸与模型', 'Box', true]
    ]
  })) {
    for (const [id, label, icon, exportable = false, pinOnOpen = false] of entries)
      registry.register({
        id,
        label,
        icon,
        master,
        exportable,
        pinOnOpen,
        mount: mounts[id],
        captureState: ({ root, api }) => ({ positions: snapshot(root), local: api.capture?.() }),
        restoreState: ({ api }, state) => {
          api.fit?.()
          api.restore?.(state?.local)
          resume(state?.positions)
        },
        focusAnchor: ({ api }, anchor) => (typeof anchor === 'function' ? anchor() : api.jump?.(anchor))
      })
  }
  return registry
}
function projectData(index) {
  const demo = index === 1
  const files = []
  const add = (id, title, text, key = String(id)) => files.push({ id, title, text, key })
  if (demo) {
    add(1, '门店退款核对方案.md', refundDraft)
    add(1, '排版示例.md', typeDraft, 'typesetting')
    for (const [id, name] of [
      [3, '退款订单.csv'],
      [4, '异常金额分布'],
      [2, '退款核对.pdf'],
      [7, '全额退款处理规则'],
      [14, '退款复现.mp4'],
      [5, '会议片段.mp3'],
      [6, '山屿商店 · 收银台'],
      [8, '核对任务'],
      [9, '旁白追问'],
      [10, '退款交付记录'],
      [11, '全额退款流程'],
      [12, '复盘汇报.pptx'],
      [13, '退款页面.png'],
      [15, '退款页 · 两版设计'],
      [16, '门店反馈.eml'],
      [17, '交付复核.zip'],
      [18, '台面终端.stl']
    ])
      add(id, name)
  } else if (index === 2)
    add(1, '拣货动线观察.md', '# 拣货动线观察\n\n先记录早班拣货员从货架到复核台的往返次数。\n\n- [ ] 确认观察时段')
  return {
    demo,
    files,
    orders: demo ? raw() : [],
    index,
    name: ['空白企业项目', '山屿商店 · 退款核对', '华沣物流 · 拣货提效'][index],
    refs: [],
    pending: [],
    runs: [],
    following: false
  }
}

const dest = (n) => {
  let ext = n.toLowerCase().split('.').at(-1)
  return ['pdf', 'docx', 'png', 'jpg', 'jpeg'].includes(ext) ? 2 : ['csv', 'xlsx'].includes(ext) ? 3 : ext === 'pptx' ? 12 : null
}
