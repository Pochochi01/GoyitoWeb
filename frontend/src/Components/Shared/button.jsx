import React from 'react'

// Antes renderizaba <buttom> (etiqueta inexistente): no era enfocable, no
// respondía al teclado y nunca llamaba al handler.
// Acepta `handler` y también `handleOrderPopup` (nombre usado históricamente).
const Button = ({ text, bgColor, textColor, handler, handleOrderPopup, className = '', ...rest }) => {
  const onClick = handler || handleOrderPopup
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${bgColor} ${textColor} inline-flex items-center justify-center min-h-[44px] py-2 px-8 rounded-full
        font-semibold whitespace-nowrap cursor-pointer relative z-10
        transition-transform duration-300 hover:scale-105 active:scale-[0.97]
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary
        dark:focus-visible:ring-offset-gray-900 ${className}`}
      {...rest}
    >
      {text}
    </button>
  )
}

export default Button
