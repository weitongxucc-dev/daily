function bindDivider(root, divider, manual, getRatio, setRatio) {
  divider.tabIndex = 0
  for (const [key, value] of Object.entries({
    role: 'separator',
    'aria-label': '工作台宽度',
    'aria-orientation': 'vertical',
    'aria-valuemin': 45,
    'aria-valuemax': 55
  }))
    divider.setAttribute(key, value)
  divider.onpointerdown = (e) => {
    manual()
    divider.setPointerCapture(e.pointerId)
    root.classList.add('dragging')
  }
  divider.onpointermove = (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return
    setRatio(big((root.getBoundingClientRect().right - e.clientX) / root.clientWidth, 0.45, 0.55))
  }
  divider.onlostpointercapture = () => root.classList.remove('dragging')
  divider.ondblclick = () => {
    setRatio(0.5)
  }
  divider.onkeydown = (e) => {
    if (!['Home', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    manual()
    setRatio(e.key === 'Home' ? 0.5 : big(getRatio() + (e.key === 'ArrowLeft' ? 0.01 : -0.01), 0.45, 0.55))
  }
}
