import { createSignal } from 'solid-js'
import   SvgEditor  from "./SvgEditor"

function App() {
  const [count, setCount] = createSignal(0)

  return (
    <>
    <SvgEditor/>
    </>
  )
}

export default App
