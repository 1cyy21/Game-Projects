Powerups = Class{}

function Powerups:init(x, y, width, height, type)
    self.x = 0
    self.y = 0 
    self.width = width
    self.height = height
    self.type = type
    self.active = true
end

function Powerups:update(dt)

end

function Powerups:render()
    if not self.active then return end
    love.graphics.rectangle('fill', self.x, self.y, self.width, self.height)
    love.graphics.print(self.type, self.x, self.y - 10)
end

function Powerups:collides(ball)
    if not self.active then return false end
    return not(
        ball.x > self.x + self.width or 
        self.x > ball.x + ball.width or
        ball.y > self.y + self.height or 
        self.y > ball.y + ball.height
    )
end